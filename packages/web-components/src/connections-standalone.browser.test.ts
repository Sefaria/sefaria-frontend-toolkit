import {
  createSefariaClient,
  zCoreLinkResponse,
  type CoreLinkObject,
  type CoreLinkResponse,
} from "@sefaria/api-client";
import { afterEach, expect, test, vi } from "vitest";

import linksFixture from "../../client/test/fixtures/links-targum-2026-08-30.json";
import { SefariaConnectionsPanel } from "./connections-panel-element.js";

function linksPayload(): CoreLinkResponse {
  const parsed = zCoreLinkResponse.parse(linksFixture);
  if (!Array.isArray(parsed) || !parsed[0] || "isSheet" in parsed[0]) {
    throw new TypeError("Expected a text-link fixture.");
  }
  const first = parsed[0] as CoreLinkObject;
  return [
    {
      ...first,
      _id: "micah-commentary",
      category: "Commentary",
      anchorRef: "Micah 6:8",
      anchorRefExpanded: ["Micah 6:8"],
      sourceRef: "Rashi on Micah 6:8",
      sourceHeRef: 'רש"י על מיכה ו׳:ח׳',
      index_title: "Rashi on Micah",
    },
  ];
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve));
}

test("Connections Panel does not expose public data", () => {
  const element = new SefariaConnectionsPanel();
  expect("data" in element).toBe(false);
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("explicit clients use getLinks with the default withText request", async () => {
  const linksFetch = vi.fn<typeof fetch>(async () =>
    jsonResponse(linksPayload()),
  );
  const connections = new SefariaConnectionsPanel();
  connections.sref = "Micah 6:8";
  connections.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: linksFetch }),
  };
  document.body.append(connections);

  await settle();
  await connections.updateComplete;
  expect(linksFetch).toHaveBeenCalledTimes(1);
  const linksRequest = linksFetch.mock.calls[0]?.[0] as Request;
  const linksUrl = new URL(linksRequest.url);
  expect(linksUrl.pathname).toBe("/api/links/Micah%206%3A8");
  expect(linksUrl.searchParams.get("with_text")).toBe("1");
  expect(linksUrl.searchParams.get("with_sheet_links")).toBe("0");
});

test("explicit capabilities receive getLinks operations", async () => {
  const getLinks = vi.fn(async () => ({
    payload: linksPayload(),
    status: 200,
  }));
  const connections = new SefariaConnectionsPanel();
  connections.sref = "Micah 6:8";
  connections.withText = false;
  connections.source = { kind: "custom", loader: { getLinks } };
  document.body.append(connections);

  await settle();
  expect(getLinks).toHaveBeenCalledWith(
    { sref: "Micah 6:8", withText: false },
    expect.any(AbortSignal),
  );
});

test("fixing invalid pagination reprojects the same capture without a request", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => {
    const response = jsonResponse(linksPayload());
    response.headers.set("x-sefaria-key-status", "not_accepted");
    return response;
  });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const connections = new SefariaConnectionsPanel();
  const listener = vi.fn<(event: Event) => void>();
  connections.addEventListener("sefaria-connections-panel-error", listener);
  connections.sref = "Micah 6:8";
  connections.page = -1;
  connections.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch }),
  };
  try {
    document.body.append(connections);
    await vi.waitFor(() => expect(connections.status).toBe("error"));
    expect(warn).not.toHaveBeenCalled();
    connections.page = 0;
    await vi.waitFor(() => expect(connections.status).toBe("ready"));
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("did not accept"),
    );
    expect(listener).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    warn.mockRestore();
  }
});

test("conflicting link IDs report an acquired failure without replacing the capture", async () => {
  const links = linksPayload();
  if (
    !Array.isArray(links) ||
    links[0] === undefined ||
    "isSheet" in links[0]
  ) {
    throw new TypeError("Expected text-link fixture.");
  }
  const body = [links[0], { ...links[0], category: "Conflicting category" }];
  const getLinks = vi
    .fn(async (): Promise<{ status: number; payload: CoreLinkResponse }> => ({
      status: 200,
      payload: body,
    }))
    .mockResolvedValueOnce({ status: 200, payload: links });
  const connections = new SefariaConnectionsPanel();
  const listener = vi.fn<(event: Event) => void>();
  connections.addEventListener("sefaria-connections-panel-error", listener);
  connections.sref = "Micah 6:8";
  connections.category = "Commentary";
  connections.source = { kind: "custom", loader: { getLinks } };
  document.body.append(connections);
  await vi.waitFor(() => expect(connections.status).toBe("ready"));
  connections.withText = false;
  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: { status: 200, body },
  });
  await connections.updateComplete;
  expect(connections.shadowRoot?.textContent).toContain("Rashi on Micah 6:8");
  expect(getLinks).toHaveBeenCalledTimes(2);
});

test("Load previews can be tried again after it fails", async () => {
  const getLinks = vi
    .fn(async (_request: { sref: string; withText: boolean }) => ({
      status: 200,
      payload: linksPayload() as unknown,
    }))
    .mockImplementationOnce(async () => ({
      status: 200,
      payload: linksPayload() as unknown,
    }))
    .mockImplementationOnce(async () => ({
      status: 400,
      payload: { error: "Too large.", ref: "Micah 6:8" },
    }));
  const element = new SefariaConnectionsPanel();
  element.withText = false;
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getLinks } };
  document.body.append(element);
  const previews = () =>
    [...(element.shadowRoot?.querySelectorAll("button") ?? [])].find((button) =>
      button.textContent?.includes("Load previews"),
    );
  await vi.waitFor(() => expect(previews()).toBeDefined());

  previews()!.click();
  await vi.waitFor(() => expect(element.status).toBe("error"));
  previews()!.click();

  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(previews()).toBeUndefined();
  expect(getLinks.mock.calls.map(([request]) => request.withText)).toEqual([
    false,
    true,
    true,
  ]);
});

test("a listener that turns previews on itself still causes one request", async () => {
  const getLinks = vi.fn(
    async (_request: { sref: string; withText: boolean }) => ({
      status: 200,
      payload: linksPayload(),
    }),
  );
  const element = new SefariaConnectionsPanel();
  element.withText = false;
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getLinks } };
  element.addEventListener("sefaria-connections-preview-request", () => {
    element.withText = true;
  });
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));

  [...element.shadowRoot!.querySelectorAll("button")]
    .find((button) => button.textContent?.includes("Load previews"))!
    .click();

  await vi.waitFor(() => expect(getLinks).toHaveBeenCalledTimes(2));
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(getLinks).toHaveBeenCalledTimes(2);
});

test("changing the reference during a preview retry drops the retry", async () => {
  const getLinks = vi.fn(
    async (request: { sref: string; withText: boolean }) =>
      request.withText
        ? { status: 400, payload: { error: "Too large.", ref: request.sref } }
        : { status: 200, payload: linksPayload() },
  );
  const element = new SefariaConnectionsPanel();
  element.withText = false;
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getLinks } };
  document.body.append(element);
  const clickPreviews = () =>
    [...element.shadowRoot!.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Load previews"))!
      .click();
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  clickPreviews();
  await vi.waitFor(() => expect(element.status).toBe("error"));

  element.addEventListener("sefaria-connections-preview-request", () => {
    element.sref = "Micah 6:7";
    element.withText = false;
  });
  clickPreviews();

  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(getLinks.mock.calls.slice(2).map(([request]) => request)).toEqual([
    { sref: "Micah 6:7", withText: false },
  ]);
});

test("changing the source during a preview retry loads the new source once", async () => {
  const failing = vi.fn(async (request: { sref: string; withText: boolean }) =>
    request.withText
      ? { status: 400, payload: { error: "Too large.", ref: request.sref } }
      : { status: 200, payload: linksPayload() },
  );
  const replacement = vi.fn(async () => ({
    status: 200,
    payload: linksPayload(),
  }));
  const element = new SefariaConnectionsPanel();
  element.withText = false;
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getLinks: failing } };
  document.body.append(element);
  const clickPreviews = () =>
    [...element.shadowRoot!.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Load previews"))!
      .click();
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  clickPreviews();
  await vi.waitFor(() => expect(element.status).toBe("error"));

  element.addEventListener("sefaria-connections-preview-request", () => {
    queueMicrotask(() => {
      element.source = { kind: "custom", loader: { getLinks: replacement } };
    });
  });
  clickPreviews();

  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(replacement).toHaveBeenCalledTimes(1);
});

test("retained links use the category chosen while the failed reload was pending", async () => {
  let rejectReload!: (reason: unknown) => void;
  const reload = new Promise<never>((_resolve, reject) => {
    rejectReload = reject;
  });
  const getLinks = vi
    .fn((): Promise<{ status: number; payload: unknown }> => reload)
    .mockResolvedValueOnce({ status: 200, payload: linksPayload() });
  const connections = new SefariaConnectionsPanel();
  connections.sref = "Micah 6:8";
  connections.source = { kind: "custom", loader: { getLinks } };
  document.body.append(connections);
  await vi.waitFor(() => expect(connections.status).toBe("ready"));
  connections.withText = false;
  await vi.waitFor(() => expect(getLinks).toHaveBeenCalledTimes(2));
  connections.category = "Commentary";
  await connections.updateComplete;
  rejectReload(new Error("Links unavailable."));

  await vi.waitFor(() => {
    expect(connections.status).toBe("error");
    expect(
      connections.shadowRoot?.querySelector('button[aria-pressed="true"]')
        ?.textContent,
    ).toContain("Commentary");
  });
  expect(getLinks).toHaveBeenCalledTimes(2);
});

test("invalid acquired data leaves the panel in an error state and publishes the cause", async () => {
  const connectionsErrors = vi.fn();
  const connections = new SefariaConnectionsPanel();
  connections.addEventListener(
    "sefaria-connections-panel-error",
    connectionsErrors,
  );
  connections.sref = "Micah 6:8";
  connections.source = {
    kind: "custom",
    loader: {
      getLinks: async () => ({
        payload: [{ _id: 42 }],
        status: 200,
        keyStatus: "not_accepted",
      }),
    },
  };
  document.body.append(connections);

  await vi.waitFor(() => {
    expect(connections.status).toBe("error");
  });
  expect(
    connections.shadowRoot?.querySelector('[role="alert"]'),
  ).not.toBeNull();
  expect(connectionsErrors).toHaveBeenCalledTimes(1);
  expect(connectionsErrors.mock.calls[0]?.[0].detail.error).toBeInstanceOf(
    Error,
  );
  expect(connectionsErrors.mock.calls[0]?.[0]).not.toHaveProperty(
    "detail.keyStatus",
  );
});

test("unsupported source produces an explicit accessible error", async () => {
  const connections = new SefariaConnectionsPanel();
  const listener = vi.fn<(event: Event) => void>();
  connections.addEventListener("sefaria-connections-panel-error", listener);
  connections.sref = "Micah 6:8";
  connections.source = { kind: "custom", loader: {} };
  document.body.append(connections);

  await settle();
  expect(
    connections.shadowRoot?.querySelector('[role="alert"]')?.textContent,
  ).toContain("This content couldn't be loaded.");
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: {
      error: { message: expect.stringContaining("does not support links") },
    },
  });
});

test("network failures do not retry after reconnect", async () => {
  const failure = new Error("offline");
  const linksFetch = vi.fn<typeof fetch>(async () => {
    throw failure;
  });
  const connections = new SefariaConnectionsPanel();
  connections.sref = "Micah 6:8";
  connections.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: linksFetch }),
  };
  document.body.append(connections);
  await settle();
  expect(
    connections.shadowRoot?.querySelector('[role="alert"]')?.textContent,
  ).toContain("This content couldn't be loaded.");
  expect(connections.shadowRoot?.textContent).not.toContain(failure.message);
  connections.remove();
  document.body.append(connections);
  await settle();
  expect(linksFetch).toHaveBeenCalledTimes(1);
});

test.each([
  { status: 200, body: { error: "Unknown links reference." }, visitor: true },
  {
    status: 400,
    body: { error: "Set with_text to 0.", ref: "Micah 6:8" },
    visitor: false,
  },
  {
    status: 403,
    body: {
      error: "Origin is not allowed.",
      code: "origin_not_allowed",
      help: "https://developers.sefaria.org/docs/how-to-get-and-use-a-sefaria-api-key#origin_not_allowed",
    },
    visitor: false,
  },
  { status: 503, body: { error: "Internal service detail." }, visitor: false },
])(
  "reports links HTTP $status with an event and safe visible copy",
  async ({ status, body, visitor }) => {
    const errors = vi.fn();
    const connections = new SefariaConnectionsPanel();
    connections.addEventListener("sefaria-connections-panel-error", errors);
    connections.sref = "Micah 6:8";
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      jsonResponse(body, status),
    );
    connections.source = {
      kind: "client",
      client: createSefariaClient({ cache: false, fetch }),
    };
    document.body.append(connections);

    await vi.waitFor(() => {
      expect(errors).toHaveBeenCalledTimes(1);
      expect(connections.status).toBe("error");
      const alert = connections.shadowRoot?.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain(
        visitor ? body.error : `HTTP ${status}`,
      );
      if (!visitor) expect(alert?.textContent).not.toContain(body.error);
    });
    expect(errors.mock.calls[0]?.[0]).toMatchObject({
      detail: { sref: connections.sref, status, body },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);
