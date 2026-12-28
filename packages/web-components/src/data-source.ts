import type { SefariaClient } from "@sefaria/api-client";

import { setPendingSefariaDataSource } from "./data-source-state.js";

/** Corrected operation result returned by a host data loader. */
export interface SefariaDataLoaderResponse {
  /** Unknown corrected payload validated by the receiving component. */
  readonly payload: unknown;
  /** Documented HTTP-equivalent response status. */
  readonly status: number;
}

/** Text operation requested by a standalone component. */
export interface SefariaTextLoadRequest {
  /** Public Sefaria reference. */
  readonly sref: string;
  /** Serialized v3 version selectors. */
  readonly versions: readonly string[];
  /** Required v3 response format. */
  readonly returnFormat: "default";
}

/** Links operation requested by a standalone component. */
export interface SefariaLinksLoadRequest {
  /** Public Sefaria reference. */
  readonly sref: string;
  /** Whether connected text is required. */
  readonly withText: boolean;
}

/** Structural host data loader for environments such as MCP Apps. */
export interface SefariaDataLoader {
  /** Performs a v3 text operation when supported by the host. */
  readonly getText?: (
    request: SefariaTextLoadRequest,
    signal: AbortSignal,
  ) => Promise<SefariaDataLoaderResponse>;

  /** Performs a links operation when supported by the host. */
  readonly getLinks?: (
    request: SefariaLinksLoadRequest,
    signal: AbortSignal,
  ) => Promise<SefariaDataLoaderResponse>;
}

/** Explicit data source selected by configuration or one element. */
export type SefariaDataSource =
  | {
      /** Uses an existing branded toolkit client and its per-client cache. */
      readonly kind: "client";
      /** Existing branded toolkit client. */
      readonly client: SefariaClient;
    }
  | {
      /** Uses a structural host loader without browser fallback. */
      readonly kind: "custom";
      /** Host-provided operation loader. */
      readonly loader: SefariaDataLoader;
    }
  | {
      /** Disables standalone loading without browser fallback. */
      readonly kind: "disabled";
    };

/**
 * Documented Sefaria error response that a component cannot render, such as
 * a 403 for an API key limited to another website.
 */
export class SefariaResponseError extends Error {
  /** Documented HTTP or HTTP-equivalent response status. */
  readonly status: number;
  /** Validated documented error payload, such as `{ error, code, help }`. */
  readonly body: unknown;
  /** Original response when the failure came from a toolkit client. */
  readonly response?: Response;

  constructor(status: number, body: unknown, response?: Response) {
    const fields = isRecord(body) ? body : {};
    const code = typeof fields.code === "string" ? ` ${fields.code}` : "";
    const detail = typeof fields.error === "string" ? `: ${fields.error}` : "";
    const help = typeof fields.help === "string" ? ` (${fields.help})` : "";
    super(`Sefaria returned HTTP ${status}${code}${detail}${help}`);
    this.name = "SefariaResponseError";
    this.status = status;
    this.body = body;
    if (response !== undefined) this.response = response;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Replaces the pending module-local shared data source choice.
 *
 * @throws {Error} After the first element realizes the shared choice.
 */
export function configureSefariaDataSource(source: SefariaDataSource): void {
  setPendingSefariaDataSource(source);
}
