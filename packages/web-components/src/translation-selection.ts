import {
  text,
  type CoreV3TextsResponse,
  type CoreV3Version,
} from "@sefaria/api-client";
import type { SefariaDataSource } from "./data-source.js";
import { validateSuppliedComponentData } from "./component-controller.js";
import {
  ComponentResponseError,
  ComponentSettingError,
  responseKeyStatus,
  type ComponentLoadResponse,
} from "./load-errors.js";

/** Normalizes one API language-family preference, not a language list or role. */
export function normalizeTranslationLanguage(value: string): string {
  const language = value.trim().toLowerCase();
  if (
    !language ||
    /[|,]/u.test(language) ||
    ["all", "primary", "source", "translation"].includes(language)
  ) {
    throw new ComponentSettingError(
      "Translation language must be one full language-family name.",
    );
  }
  return language;
}

/** Missing-translation fallback policy for preferred-language selection. */
export type TranslationFallback = "default" | "none";

/** Validates the public missing-translation fallback policy. */
export function normalizeTranslationFallback(
  value: string,
): TranslationFallback {
  const fallback = value.trim().toLowerCase();
  if (fallback !== "default" && fallback !== "none") {
    throw new ComponentSettingError(
      'Translation fallback must be "default" or "none".',
    );
  }
  return fallback;
}

/** Message shown when a preferred translation family is unavailable by choice. */
export function noTranslationLanguageMessage(language: string): string {
  return `No ${normalizeTranslationLanguage(language)} text.`;
}

/** Selects a preferred captured edition without acquiring missing coverage. */
export function preferredTranslation(
  payload: CoreV3TextsResponse,
  language: string,
  versionTitle?: string,
): CoreV3Version | undefined {
  const family = normalizeTranslationLanguage(language);
  needsTranslationFallback(payload, family);
  const matches = payload.versions.filter(
    (version) =>
      version.languageFamilyName.toLowerCase() === family &&
      (versionTitle === undefined ||
        version.versionTitle === versionTitle.replaceAll("_", " ")),
  );
  if (matches.some((version) => version.isSource)) {
    throw new TypeError(
      "/versions: the preferred language returned a source edition, not a translation.",
    );
  }
  if (matches.length > 1) {
    throw new TypeError(
      "/versions: more than one edition matches the preferred translation.",
    );
  }
  if (matches[0] !== undefined || versionTitle !== undefined) return matches[0];
  if (
    payload.available_versions.some(
      (version) => version.languageFamilyName.toLowerCase() === family,
    )
  ) {
    throw new TypeError(
      "/versions: preferred translation is available but its text was not captured.",
    );
  }
  return undefined;
}

/** Whether a validated API warning permits exactly one default-translation request. */
export function needsTranslationFallback(
  payload: CoreV3TextsResponse,
  language: string,
): boolean {
  const family = normalizeTranslationLanguage(language);
  const missing = payload.warnings.some(
    (warning) => warning[family]?.warning_code === 102,
  );
  if (!missing) return false;
  if (
    payload.versions.some(
      (version) => version.languageFamilyName.toLowerCase() === family,
    ) ||
    payload.available_versions.some(
      (version) => version.languageFamilyName.toLowerCase() === family,
    )
  ) {
    throw new TypeError(
      "/warnings: missing-language warning contradicts captured edition evidence.",
    );
  }
  return true;
}

/** One corrected response, including documented HTTP failures. */
export type SelectedTextResponse = Pick<ComponentLoadResponse, "keyStatus"> &
  (
    | { readonly status: 200; readonly payload: CoreV3TextsResponse }
    | {
        readonly status: 400 | 404;
        readonly payload: { readonly error: string };
      }
  );

/** Element-owned phase marker; retains no response data. */
export interface SelectedTextProgress {
  /** Whether the original operation already established language absence. */
  fallback: boolean;
  /** A successful HTTP phase observed that Sefaria ignored the configured key. */
  ignoredKey?: boolean;
}

/** Acquires text with at most one explicit missing-language fallback. */
export async function acquireSelectedText(
  source: SefariaDataSource,
  sref: string,
  versions: readonly string[],
  translationLanguage: string | undefined,
  translationFallback: TranslationFallback = "default",
  signal: AbortSignal,
  progress: SelectedTextProgress = { fallback: false },
): Promise<SelectedTextResponse> {
  const family =
    translationLanguage === undefined
      ? undefined
      : normalizeTranslationLanguage(translationLanguage);
  const fallbackSelectors = versions.map((selector) =>
    selector === family ? "translation" : selector,
  );
  if (progress.fallback) return await load(fallbackSelectors);
  const first = await load(versions);
  if (
    first.status !== 200 ||
    family === undefined ||
    !versions.includes(family)
  )
    return first;
  try {
    const missing = needsTranslationFallback(first.payload, family);
    if (
      !missing &&
      !first.payload.versions.some(
        (version) => version.languageFamilyName.toLowerCase() === family,
      )
    ) {
      throw new TypeError(
        "/versions: the requested language is absent without a matching missing-language warning.",
      );
    }
    progress.fallback = missing && translationFallback === "default";
  } catch (cause) {
    throw new ComponentResponseError("unusable-response", first, { cause });
  }
  return progress.fallback ? await load(fallbackSelectors) : first;

  async function load(
    selectors: readonly string[],
  ): Promise<SelectedTextResponse> {
    signal.throwIfAborted();
    let payload: unknown;
    let status: number;
    let keyStatus: string | undefined;
    if (source.kind === "disabled") {
      throw new Error("Sefaria data loading is disabled.");
    }
    if (source.kind === "client") {
      const result = await text.getV3Texts({
        client: source.client,
        path: { tref: sref },
        query: { version: [...selectors], return_format: "default" },
        signal,
      });
      payload = result.data ?? result.error;
      status = result.response.status;
      keyStatus = responseKeyStatus(result.response);
    } else {
      if (source.loader.getText === undefined) {
        throw new Error("The selected data source does not support text.");
      }
      const result = await source.loader.getText(
        { sref, versions: selectors, returnFormat: "default" },
        signal,
      );
      payload = result.payload;
      status = result.status;
    }
    signal.throwIfAborted();
    const received = {
      status,
      payload,
      ...(keyStatus === undefined ? {} : { keyStatus }),
    };
    const selector = { method: "GET", path: "/api/v3/texts/{tref}", status };
    try {
      if (status === 200) {
        const validated = validateSuppliedComponentData<CoreV3TextsResponse>(
          selector,
          payload,
        );
        if (keyStatus === "not_accepted") progress.ignoredKey = true;
        return { ...received, status, payload: validated };
      }
      if (status === 400 || status === 404) {
        return {
          ...received,
          status,
          payload: validateSuppliedComponentData<{ readonly error: string }>(
            selector,
            payload,
          ),
        };
      }
      if (source.kind === "custom")
        validateSuppliedComponentData(selector, payload);
    } catch (cause) {
      throw new ComponentResponseError("unusable-response", received, {
        cause,
      });
    }
    throw new ComponentResponseError("api-error", received);
  }
}
