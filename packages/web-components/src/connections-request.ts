import {
  related,
  type CoreLinkResponse,
  type GetLinksData,
} from "@sefaria/api-client";

import { validateSuppliedComponentData } from "./component-controller.js";
import type { ConnectionsRequest } from "./connections-panel.js";
import type { SefariaDataSource } from "./data-source.js";
import {
  ComponentResponseError,
  responseKeyStatus,
  type ComponentLoadResponse,
} from "./load-errors.js";

/** Serializes links query defaults for every connections request path. */
export function createConnectionsQuery(
  request: ConnectionsRequest,
): NonNullable<GetLinksData["query"]> {
  return {
    with_text: request.withText === false ? "0" : "1",
    with_sheet_links: "0",
  };
}

/** Acquires one corrected links response without applying component display policy. */
export async function acquireConnectionsResponse(
  source: SefariaDataSource,
  request: ConnectionsRequest,
  signal: AbortSignal,
): Promise<
  ComponentLoadResponse & {
    readonly status: 200 | 400;
    readonly payload: CoreLinkResponse;
  }
> {
  signal.throwIfAborted();
  let received: ComponentLoadResponse;
  if (source.kind === "client") {
    const result = await related.getLinks({
      client: source.client,
      path: { tref: request.tref },
      query: createConnectionsQuery(request),
      signal,
    });
    const keyStatus = responseKeyStatus(result.response);
    received = {
      status: result.response.status,
      payload: result.data ?? result.error,
      ...(keyStatus === undefined ? {} : { keyStatus }),
    };
  } else {
    if (source.kind === "disabled")
      throw new Error("Sefaria data loading is disabled.");
    if (source.loader.getLinks === undefined) {
      throw new Error("The selected data source does not support links.");
    }
    const { status, payload } = await source.loader.getLinks(
      { sref: request.tref, withText: request.withText !== false },
      signal,
    );
    received = { status, payload };
  }
  signal.throwIfAborted();
  const { status, payload } = received;
  try {
    const selector = { method: "GET", path: "/api/links/{tref}", status };
    if (status === 200 || status === 400) {
      return {
        ...received,
        status,
        payload: validateSuppliedComponentData<CoreLinkResponse>(
          selector,
          payload,
        ),
      };
    }
    if (source.kind === "custom")
      validateSuppliedComponentData(selector, payload);
  } catch (cause) {
    throw new ComponentResponseError("unusable-response", received, { cause });
  }
  throw new ComponentResponseError("api-error", received);
}
