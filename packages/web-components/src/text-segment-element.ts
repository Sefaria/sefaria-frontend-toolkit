import type { CoreV3TextsResponse } from "@sefaria/api-client";
import { css, html, nothing, type PropertyValues } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import type { VocalizationMode } from "@sefaria/text-transform";

import type { SefariaDataSource } from "./data-source.js";
import { resolveSefariaDataSource } from "./data-source-state.js";
import { optionalStringConverter } from "./attribute-converters.js";
import {
  acquireSelectedText,
  normalizeTranslationLanguage,
  normalizeTranslationFallback,
  type SelectedTextProgress,
} from "./translation-selection.js";
import { validateSuppliedComponentData } from "./component-controller.js";
import {
  ComponentResponseError,
  ComponentSettingError,
  captureLoadInputs,
  componentLoadErrorDetail,
  componentLoadMessage,
  suppliedDataFailure,
  warnIgnoredKey,
  type ComponentLoadResponse,
} from "./load-errors.js";
import { getPreparedState, setPreparedState } from "./prepared-state.js";
import {
  SefariaElement,
  type SefariaElementStatus,
} from "./sefaria-element.js";
import type {
  TextSegmentDataViewModel,
  TextSegmentSelectedData,
  TextSegmentSelectedVersion,
  TextSegmentSelectedVersionInfo,
  TextSegmentViewModel,
} from "./text-segment.js";
import {
  createTextSegmentViewModel,
  projectTextSegmentValue,
} from "./text-segment.js";
import {
  assertVocalizationMode,
  deriveTextSegmentDisplay,
  type TextSegmentDisplay,
} from "./vocalization-display.js";

const NOTE_PLACEHOLDER_PATTERN = /<span data-sefaria-note="(\d+)"><\/span>/gu;
const loadInputs = [
  "sref",
  "data",
  "source",
  "language",
  "translationFallback",
  "versionTitle",
] as const;

/**
 * Shows the text of one passage in one selected edition.
 *
 * @data `data` takes the body of a successful `GET /api/v3/texts/{tref}` response, typed `CoreV3TextsResponse` from `@sefaria/api-client`. It also accepts a `TextSegmentSelectedData` object with `kind: "selected"`. When `data` is defined, the element uses it instead of loading `sref`, even when it is invalid. It treats the value as a status 200 response.
 * @empty The element shows its empty state when the chosen edition has no text. The message depends on how the edition was chosen. If the default primary edition is missing, you see `No primary text is available.` If an edition you selected has no text, you can see a message that names that edition. On some paths, the element shows the response's warning instead.
 * @fires sefaria-text-segment-error - Reports a failure while loading or validating data from `sref`. See [error event details](/help/troubleshoot-a-page.md#error-event-details).
 * @eventDetail sefaria-text-segment-error - SefariaComponentErrorDetail
 */
export class SefariaTextSegment extends SefariaElement {
  /** Lit property metadata for declarative data and presentation state. */
  static override properties = {
    sref: { type: String, useDefault: true },
    data: { attribute: false },
    source: { attribute: false },
    translationFallback: {
      type: String,
      attribute: "translation-fallback",
      reflect: true,
      useDefault: true,
    },
    language: {
      type: String,
      attribute: "language",
      converter: optionalStringConverter,
    },
    versionTitle: {
      type: String,
      attribute: "version-title",
      converter: optionalStringConverter,
    },
    vocalizationMode: {
      type: String,
      attribute: "vocalization-mode",
      useDefault: true,
    },
  };

  /** Text-segment layout, typography, footnotes, and containment styles. */
  static override styles = [
    ...SefariaElement.styles,
    css`
      :host {
        /* A lone passage reads as page text unless the host sets a surface. */
        background: var(--sefaria-surface, transparent);
        max-width: 100%;
        min-width: 0;
      }

      article,
      .body,
      .body-part {
        max-width: 100%;
        min-width: 0;
      }

      .body,
      .body-part,
      .footnotes {
        overflow-wrap: anywhere;
        word-break: break-word;
      }

      .body {
        line-height: 1.68;
      }

      article[lang|="he"],
      article[lang|="arc"] {
        font-family: var(--_sefaria-font-hebrew);
        font-size: 1.075em;
      }

      article[lang|="he"] .body,
      article[lang|="arc"] .body {
        line-height: 1.78;
      }

      article:not([lang|="he"]):not([lang|="arc"]) {
        font-family: var(--_sefaria-font-english);
      }

      .footnote-marker {
        margin-inline: 0.1em;
      }

      .footnotes {
        margin-block: 1rem 0;
        padding-inline-start: 1.5rem;
        color: var(--_sefaria-fg-muted);
        font-size: 0.875em;
        line-height: 1.5;
        list-style: none;
      }

      .footnote-label {
        margin-inline-end: 0.35em;
      }
    `,
  ];

  /** The Sefaria reference to load when `data` isn't set. */
  declare sref: string;
  /** Sefaria API response data to render. When it's set, the element doesn't fetch anything. */
  declare data: unknown | undefined;
  /** Where this element gets its data, instead of the shared data source. */
  declare source: SefariaDataSource | undefined;
  /** Full language-family name, such as `hebrew` or `french`. Omit to show Sefaria's primary edition. */
  declare language: string | undefined;
  /** Exact edition in `language`, or among primary editions when no language is set. Exact titles never fall back. */
  declare versionTitle: string | undefined;
  /** What happens when the preferred translation language is missing: `default` loads Sefaria's default translation, `none` shows a status such as "No french text.". */
  declare translationFallback: "default" | "none";
  /** How much Hebrew vowel and cantillation marking to keep. `none` removes both. */
  declare vocalizationMode: VocalizationMode;

  #displayViewModel: TextSegmentDataViewModel | undefined;
  #displayMode: VocalizationMode | undefined;
  #displayValue: TextSegmentDisplay | undefined;
  #active:
    | {
        readonly id: number;
        readonly controller: AbortController;
        readonly progress: SelectedTextProgress;
      }
    | undefined;
  #nextOperationId = 1;
  #declarativeActive = false;
  #resumeOnConnect = false;
  #interruptedProgress: SelectedTextProgress | undefined;
  #committedViewModel: TextSegmentViewModel | undefined;
  #committedRef: string | undefined;
  #ownedViewModel: TextSegmentViewModel | undefined;
  #loadAlert: string | undefined;

  constructor() {
    super();
    this.sref = "";
    this.data = undefined;
    this.source = undefined;
    this.language = undefined;
    this.versionTitle = undefined;
    this.translationFallback = "none";
    this.vocalizationMode = "taamim_and_nikkud";
  }

  /** Details of the edition currently shown. */
  get selectedVersion(): TextSegmentSelectedVersionInfo | undefined {
    const viewModel = this.#viewModel;
    return viewModel?.state === "data"
      ? {
          actualLanguage: viewModel.actualLanguage,
          direction: viewModel.direction,
        }
      : undefined;
  }

  /** Loading state: `"empty"`, `"loading"`, `"ready"` or `"error"`. */
  get status(): SefariaElementStatus {
    return this.#loadAlert === undefined ? statusOf(this.#viewModel) : "error";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.#resumeOnConnect) {
      queueMicrotask(() => {
        if (this.isConnected && this.#resumeOnConnect) {
          this.#resumeOnConnect = false;
          this.#reconcile();
        }
      });
    }
  }

  override disconnectedCallback(): void {
    if (this.#active !== undefined) {
      this.#interruptedProgress = this.#active.progress;
      this.#active.controller.abort(
        new DOMException("Text segment disconnected.", "AbortError"),
      );
      this.#active = undefined;
      this.#resumeOnConnect = true;
    }
    super.disconnectedCallback();
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (loadInputs.some((key) => changed.has(key))) {
      this.#interruptedProgress = undefined;
      this.#resumeOnConnect = false;
      this.#reconcile();
    }
  }

  protected override render() {
    assertVocalizationMode(this.vocalizationMode);
    const viewModel = this.#viewModel;
    if (!viewModel) {
      return nothing;
    }

    switch (viewModel.state) {
      case "loading":
      case "empty":
        return html`<p role="status" aria-live="polite">
          ${viewModel.message}
        </p>`;
      case "error":
        return html`<p role="alert">${viewModel.message}</p>`;
      case "data":
        return html`${this.#loadAlert === undefined ? nothing : html`<p role="alert">${this.#loadAlert}</p>`}${this.#renderData(viewModel)}`;
    }
  }

  #renderData(viewModel: TextSegmentDataViewModel) {
    const display = this.#display(viewModel);
    const hasFootnoteBodies = display.notes.some(
      (note) => note.contentHtml !== null,
    );
    const bodyHtml = decorateFootnotePlaceholders(
      display.bodyHtml,
      display.notes,
    );

    return html`
      <article lang=${viewModel.actualLanguage} dir=${viewModel.direction}>
        <div class="body">
          <span class="body-part">${unsafeHTML(bodyHtml)}</span>
        </div>
        ${
          hasFootnoteBodies
            ? html`<ol class="footnotes">
                ${display.notes.map((note) =>
                  note.contentHtml === null
                    ? nothing
                    : html`<li data-note-index=${note.key}>
                        <span class="footnote-label"
                          >${unsafeHTML(note.markerHtml)}</span
                        >
                        ${unsafeHTML(
                          decorateFootnotePlaceholders(
                            note.contentHtml,
                            display.notes,
                          ),
                        )}
                      </li>`,
                )}
              </ol>`
            : nothing
        }
      </article>
    `;
  }

  #display(viewModel: TextSegmentDataViewModel): TextSegmentDisplay {
    if (
      this.#displayValue === undefined ||
      this.#displayViewModel !== viewModel ||
      this.#displayMode !== this.vocalizationMode
    ) {
      this.#displayViewModel = viewModel;
      this.#displayMode = this.vocalizationMode;
      this.#displayValue = deriveTextSegmentDisplay(
        viewModel,
        this.vocalizationMode,
      );
    }
    return this.#displayValue;
  }

  #reconcile(): void {
    if (!this.isConnected) {
      this.#resumeOnConnect = true;
      return;
    }
    if (this.data !== undefined) {
      this.#declarativeActive = true;
      this.#cancelActive("Superseded by supplied text-segment data.");
      try {
        const viewModel = this.#project(this.data);
        if (viewModel.state === "error") throw new Error(viewModel.message);
        this.#commit(viewModel);
      } catch (error) {
        this.#commit(suppliedDataFailure(this, this.#viewModel, error));
      }
      return;
    }

    const sref = this.sref.trim();
    if (sref.length === 0) {
      this.#cancelActive("Text-segment inputs were cleared.");
      if (this.#declarativeActive) this.#clear();
      this.#declarativeActive = false;
      return;
    }

    this.#declarativeActive = true;
    this.#startLoad(sref);
  }

  #startLoad(sref: string): void {
    this.#cancelActive("Superseded text-segment load.");
    const active = {
      id: this.#nextOperationId++,
      controller: new AbortController(),
      progress: this.#interruptedProgress ?? { fallback: false },
    };
    this.#interruptedProgress = undefined;
    this.#active = active;
    this.#publish({
      state: "loading",
      message: `Loading ${sref}.`,
    });
    void this.#load(sref, active);
  }

  async #load(
    sref: string,
    active: {
      readonly id: number;
      readonly controller: AbortController;
      readonly progress: SelectedTextProgress;
    },
  ): Promise<void> {
    const signal = active.controller.signal;
    const matchesInputs = captureLoadInputs(this, loadInputs);
    const isCurrent = () =>
      this.#active === active &&
      this.isConnected &&
      !signal.aborted &&
      matchesInputs();
    let received: ComponentLoadResponse | undefined;
    try {
      const versions = [this.#serializedVersion()];
      const translationFallback = normalizeTranslationFallback(
        this.translationFallback,
      );
      const source = resolveSefariaDataSource(this.source);
      if (source.kind === "disabled") {
        throw new Error("Sefaria data loading is disabled.");
      }

      received = await acquireSelectedText(
        source,
        sref,
        versions,
        this.language,
        translationFallback,
        signal,
        active.progress,
      );
      if (!isCurrent()) return;
      if (received.status !== 200)
        throw new ComponentResponseError("api-error", received);
      const viewModel = this.#project(received.payload);
      if (viewModel.state === "error") throw new Error(viewModel.message);
      if (!isCurrent()) return;
      this.#active = undefined;
      this.#commit(viewModel, sref);
      if (active.progress.ignoredKey) warnIgnoredKey(this.ownerDocument);
    } catch (error) {
      if (!isCurrent()) return;
      const detail = await componentLoadErrorDetail(
        error,
        sref,
        signal,
        received,
      );
      if (!isCurrent()) return;
      this.#active = undefined;
      this.#publishDataSourceFailure(sref, componentLoadMessage(detail));
      this.dispatchEvent(
        new CustomEvent("sefaria-text-segment-error", {
          bubbles: true,
          composed: true,
          detail,
        }),
      );
    }
  }

  #project(payload: unknown): TextSegmentViewModel {
    this.#serializedVersion();
    const translationFallback = normalizeTranslationFallback(
      this.translationFallback,
    );
    if (isSelectedTextSegmentData(payload)) {
      const selected = validateSelectedTextSegmentData(payload);
      if (
        this.language !== undefined &&
        selected.version.languageFamilyName.toLowerCase() !==
          normalizeTranslationLanguage(this.language)
      ) {
        throw new TypeError(
          "/version: selected data does not match the requested language.",
        );
      }
      if (
        this.versionTitle !== undefined &&
        selected.version.versionTitle !== this.versionTitle.replaceAll("_", " ")
      ) {
        throw new TypeError(
          "/version/versionTitle: selected data does not match the requested edition.",
        );
      }
      return projectTextSegmentValue(
        selected,
        selected.version,
        selected.version.text,
      );
    }
    const validated = validateSuppliedComponentData<CoreV3TextsResponse>(
      { method: "GET", path: "/api/v3/texts/{tref}", status: 200 },
      payload,
    );
    return createTextSegmentViewModel(validated, {
      tref: this.sref,
      version: {
        ...(this.language === undefined ? {} : { language: this.language }),
        ...(this.versionTitle === undefined
          ? {}
          : { versionTitle: this.versionTitle }),
      },
      translationFallback,
    });
  }

  #serializedVersion(): string {
    const language =
      this.language === undefined
        ? "primary"
        : normalizeTranslationLanguage(this.language);
    if (this.versionTitle !== undefined && !this.versionTitle.trim()) {
      throw new ComponentSettingError(
        "Text segment version title must not be blank.",
      );
    }
    return this.versionTitle === undefined
      ? language
      : `${language}|${this.versionTitle}`;
  }

  #cancelActive(message: string): void {
    const active = this.#active;
    if (active === undefined) return;
    this.#active = undefined;
    active.controller.abort(new DOMException(message, "AbortError"));
  }

  get #viewModel(): TextSegmentViewModel | undefined {
    return getPreparedState<TextSegmentViewModel>(this);
  }

  #publish(viewModel: TextSegmentViewModel | undefined): void {
    this.#loadAlert = undefined;
    this.#ownedViewModel = viewModel;
    setPreparedState(this, viewModel);
  }

  #commit(viewModel: TextSegmentViewModel, sref?: string): void {
    this.#committedViewModel = viewModel;
    this.#committedRef = sref;
    this.#publish(viewModel);
  }

  #clear(): void {
    this.#committedViewModel = undefined;
    this.#committedRef = undefined;
    if (this.#viewModel === this.#ownedViewModel) this.#publish(undefined);
    this.#ownedViewModel = undefined;
  }

  #publishDataSourceFailure(sref: string, message: string): void {
    const retained =
      this.#committedRef === sref ? this.#committedViewModel : undefined;
    if (retained?.state === "data") {
      this.#publish(retained);
      this.#loadAlert = message;
    } else {
      this.#publish({ state: "error", errorKind: "load", message });
    }
  }
}

function statusOf(
  viewModel: TextSegmentViewModel | undefined,
): SefariaElementStatus {
  if (viewModel === undefined) return "empty";
  if (viewModel.state === "data") return "ready";
  return viewModel.state;
}

function isSelectedTextSegmentData(
  value: unknown,
): value is { readonly kind: "selected" } {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "selected"
  );
}

function validateSelectedTextSegmentData(value: {
  readonly kind: "selected";
}): TextSegmentSelectedData {
  const record = value as Readonly<Record<string, unknown>>;
  const version = readRecord(record.version, "/version");
  return {
    kind: "selected",
    ref: readString(record.ref, "/ref"),
    heRef: readString(record.heRef, "/heRef"),
    version: {
      versionTitle: readString(version.versionTitle, "/version/versionTitle"),
      language: readString(version.language, "/version/language"),
      actualLanguage: readString(
        version.actualLanguage,
        "/version/actualLanguage",
      ),
      languageFamilyName: readString(
        version.languageFamilyName,
        "/version/languageFamilyName",
      ),
      direction: readDirection(version.direction),
      text: readNullableString(version.text, "/version/text"),
    },
  };
}

function readRecord(
  value: unknown,
  path: string,
): Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`${path} must be an object.`);
  }
  return value as Readonly<Record<string, unknown>>;
}

function readString(value: unknown, path: string): string {
  if (typeof value !== "string") {
    throw new TypeError(`${path} must be a string.`);
  }
  return value;
}

function readNullableString(value: unknown, path: string): string | null {
  if (value === null || typeof value === "string") return value;
  throw new TypeError(`${path} must be a string or null.`);
}

function readDirection(
  value: unknown,
): TextSegmentSelectedVersion["direction"] {
  if (value === "ltr" || value === "rtl") return value;
  throw new TypeError('/version/direction must be "ltr" or "rtl".');
}

function decorateFootnotePlaceholders(
  source: string,
  notes: TextSegmentDisplay["notes"],
): string {
  return source.replaceAll(
    NOTE_PLACEHOLDER_PATTERN,
    (placeholder, keyText: string) => {
      const key = Number(keyText);
      const note = notes[key];
      return note?.key === key
        ? `<sup class="footnote-marker" data-note-index="${key}">${note.markerHtml}</sup>`
        : placeholder;
    },
  );
}

if (!customElements.get("sefaria-text-segment")) {
  customElements.define("sefaria-text-segment", SefariaTextSegment);
}

declare global {
  interface HTMLElementTagNameMap {
    "sefaria-text-segment": SefariaTextSegment;
  }
}
