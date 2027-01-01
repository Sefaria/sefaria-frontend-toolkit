import { SefariaContractError } from "@sefaria/api-client";
import { SuppliedComponentDataError } from "./component-controller.js";

/** Details shared by the five component-specific acquired-load error events. */
export interface SefariaComponentErrorDetail {
  /** Original rejection or an error representing a documented API failure. */
  readonly error: unknown;
  /** Requested reference for the failed load. */
  readonly sref: string;
  /** Received HTTP or loader status, when known. */
  readonly status?: number;
  /** Original JSON body, when available. Diagnostics only. */
  readonly body?: unknown;
  /** Value of the exposed `x-sefaria-key-status` header, when present. */
  readonly keyStatus?: string;
}

/** Acquired response metadata, separate from prepared rendering state. */
export interface ComponentLoadResponse {
  /** Actual response or loader status. */
  readonly status: number;
  /** Received JSON. */
  readonly payload: unknown;
  /** Exposed API key status. */
  readonly keyStatus?: string;
}

/** Captures the inputs that must still match when an asynchronous load publishes. */
export function captureLoadInputs<Element>(
  element: Element,
  keys: readonly (keyof Element)[],
): () => boolean {
  const values = keys.map((key) => element[key]);
  return () =>
    keys.every((key, index) => Object.is(element[key], values[index]));
}

/**
 * A terminal error associated with a received response.
 *
 * `api-error`: the response itself reports the failure. `unusable-response`: the response failed our
 * validation or preparation, and `cause` says why.
 */
export class ComponentResponseError extends Error {
  constructor(
    /** What went wrong with the response. */
    readonly kind: "api-error" | "unusable-response",
    /** Metadata from the failing response. */
    readonly received: ComponentLoadResponse,
    options?: ErrorOptions,
  ) {
    const message = apiMessage(received.payload);
    super(
      options?.cause instanceof Error
        ? options.cause.message
        : `HTTP ${received.status}${message === undefined ? "" : `: ${message}`}`,
      options,
    );
  }
}

/** Reads the fetch-exposed key status without assuming a key was present. */
export function responseKeyStatus(response: Response): string | undefined {
  return response.headers.get("x-sefaria-key-status") ?? undefined;
}

/** Preserves original causes and collects available response diagnostics. */
export async function componentLoadErrorDetail(
  error: unknown,
  sref: string,
  signal: AbortSignal,
  received?: ComponentLoadResponse,
): Promise<SefariaComponentErrorDetail> {
  if (error instanceof ComponentResponseError) {
    received = error.received;
    if (error.kind === "unusable-response") error = error.cause;
  }
  if (received !== undefined) {
    const { status, payload: body, keyStatus } = received;
    return {
      error,
      sref,
      status,
      body,
      ...(keyStatus === undefined ? {} : { keyStatus }),
    };
  }
  if (error instanceof SefariaContractError) {
    const body = await readDiagnosticJson(error.response, signal);
    const keyStatus = responseKeyStatus(error.response);
    return {
      error,
      sref,
      status: error.status,
      ...(body === undefined ? {} : { body }),
      ...(keyStatus === undefined ? {} : { keyStatus }),
    };
  }
  if (error instanceof SuppliedComponentDataError) {
    return { error, sref, status: error.selector.status };
  }
  return { error, sref };
}

/** Visitor-facing copy for a failure without a known status. */
export const GENERAL_LOAD_MESSAGE = "This content couldn't be loaded.";

/** Visitor-facing copy for the shared acquired-load error policy. */
export function componentLoadMessage(
  detail: SefariaComponentErrorDetail,
): string {
  // Sefaria sends visitor-readable messages for text 404s and for links errors, which arrive with HTTP 200.
  if (
    detail.error instanceof ComponentResponseError &&
    detail.error.kind === "api-error" &&
    (detail.status === 404 || detail.status === 200)
  ) {
    const message = apiMessage(detail.body);
    if (message !== undefined && message.trim() !== "") return message;
  }
  if (detail.status === 403) {
    return "This content couldn't be loaded because of a problem with this site's setup (HTTP 403). Please contact the site's owner.";
  }
  return detail.status === undefined
    ? GENERAL_LOAD_MESSAGE
    : `This content couldn't be loaded (HTTP ${detail.status}).`;
}

/** An unusable language, edition, or fallback setting, described for whoever set it. */
export class ComponentSettingError extends TypeError {}

const reportedProblems = new WeakMap<object, string>();

/**
 * Describes why supplied `data` can't be shown.
 *
 * Visitors get the general message and the console gets the problem, unless `previous`, the state being
 * replaced, already reported the same one. An invalid setting keeps its own message.
 */
export function suppliedDataFailure(
  element: HTMLElement,
  previous: object | undefined,
  error: unknown,
): {
  readonly state: "error";
  readonly errorKind: "validation";
  readonly message: string;
} {
  if (error instanceof ComponentSettingError) {
    return { state: "error", errorKind: "validation", message: error.message };
  }
  const failure = {
    state: "error",
    errorKind: "validation",
    message: GENERAL_LOAD_MESSAGE,
  } as const;
  const problem =
    error instanceof Error ? error.message : "The data could not be read.";
  reportedProblems.set(failure, problem);
  if (previous === undefined || reportedProblems.get(previous) !== problem) {
    (element.ownerDocument.defaultView ?? globalThis).console.error(
      `<${element.localName}> can't show its supplied data. ${problem}`,
    );
  }
  return failure;
}

const warnedDocuments = new WeakSet<Document>();

/** Warns once per document for a successful load with an ignored key. */
export function warnIgnoredKey(document: Document): void {
  if (warnedDocuments.has(document)) return;
  warnedDocuments.add(document);
  (document.defaultView ?? globalThis).console.warn(
    "Sefaria did not accept the configured API key. The content loaded without it.",
  );
}

function apiMessage(body: unknown): string | undefined {
  if (typeof body !== "object" || body === null || !("error" in body)) return;
  return typeof body.error === "string" ? body.error : undefined;
}

async function readDiagnosticJson(
  response: Response,
  signal: AbortSignal,
): Promise<unknown> {
  const mediaType = response.headers
    .get("content-type")
    ?.split(";", 1)[0]
    ?.trim()
    .toLowerCase();
  if (
    signal.aborted ||
    response.bodyUsed ||
    response.body?.locked ||
    !mediaType ||
    !(mediaType === "application/json" || mediaType.endsWith("+json"))
  )
    return;
  const maxBytes = 64 * 1024;
  if (Number(response.headers.get("content-length")) > maxBytes) return;
  const reader = response.clone().body?.getReader();
  if (reader === undefined) return;
  const cancel = () => {
    // Cancelling one branch of a cloned response can wait for the other branch.
    void reader.cancel().catch(() => undefined);
  };
  const diagnosticSignal = AbortSignal.any([
    signal,
    AbortSignal.timeout(1_000),
  ]);
  diagnosticSignal.addEventListener("abort", cancel, { once: true });
  try {
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = "";
    while (!diagnosticSignal.aborted) {
      const { done, value } = await reader.read();
      if (done) {
        if (!diagnosticSignal.aborted)
          return JSON.parse(text + decoder.decode());
        return;
      }
      bytes += value.byteLength;
      if (bytes > maxBytes) return;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    // Unreadable diagnostics must not replace the original contract error.
  } finally {
    diagnosticSignal.removeEventListener("abort", cancel);
    cancel();
  }
}
