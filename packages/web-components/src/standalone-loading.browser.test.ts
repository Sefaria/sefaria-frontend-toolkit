import {
  createSefariaClient,
  SefariaContractError,
  validateGetV3Texts200,
  type CoreV3TextsResponse,
} from "@sefaria/api-client";
import { html } from "lit";
import { render } from "vitest-browser-lit";
import { afterEach, expect, test, vi } from "vitest";

import { holdUpdates } from "../../../tests/hold-updates.js";
import micahFixture from "../../../examples/react-vite/src/micah-6-8.json";
import {
  SefariaBilingualSegment,
  SefariaTextSegment,
  type SefariaDataSource,
} from "./index.js";

function textPayload(): CoreV3TextsResponse {
  if (!validateGetV3Texts200(micahFixture)) {
    throw new TypeError("Expected a valid Micah 6:8 fixture.");
  }
  return structuredClone(micahFixture) as CoreV3TextsResponse;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

test("renders authoritative supplied response data with zero requests", async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  const screen = render(html`
    <sefaria-text-segment
      sref="Micah 6:8"
      .data=${textPayload()}
    ></sefaria-text-segment>
  `);

  await expect
    .element(screen.getByText("הִגִּיד", { exact: false }))
    .toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("renders an already-selected raw fragment with zero requests", async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  const screen = render(html`
    <sefaria-text-segment
      .data=${{
        kind: "selected",
        ref: "Micah 6:8",
        heRef: "מיכה ו׳:ח׳",
        version: {
          versionTitle: "Selected English",
          language: "en",
          actualLanguage: "en",
          languageFamilyName: "english",
          direction: "ltr",
          text: "Do justice and love mercy.",
        },
      }}
    ></sefaria-text-segment>
  `);

  await expect
    .element(screen.getByText("Do justice and love mercy."))
    .toBeVisible();
  expect(fetchMock).not.toHaveBeenCalled();
});

test("loads sref through an explicit client using the primary API default", async () => {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    jsonResponse(textPayload()),
  );
  const source: SefariaDataSource = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: fetchMock }),
  };
  const screen = render(html`
    <sefaria-text-segment
      sref="Micah 6:8"
      .source=${source}
    ></sefaria-text-segment>
  `);

  await expect
    .element(screen.getByText("הִגִּיד", { exact: false }))
    .toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const requestInput = fetchMock.mock.calls[0]?.[0];
  const requestUrl = new URL(
    requestInput instanceof Request ? requestInput.url : String(requestInput),
  );
  expect(requestUrl.pathname).toBe("/api/v3/texts/Micah%206%3A8");
  expect(requestUrl.searchParams.getAll("version")).toEqual(["primary"]);
  expect(requestUrl.searchParams.get("return_format")).toBe("default");
});

test("loads through an explicit host loader without browser fallback", async () => {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
  const getText = vi.fn(async () => ({
    payload: textPayload(),
    status: 200,
  }));
  const screen = render(html`
    <sefaria-text-segment
      sref="Micah 6:8"
      .source=${{
        kind: "custom",
        loader: { getText },
      }}
    ></sefaria-text-segment>
  `);

  await expect
    .element(screen.getByText("הִגִּיד", { exact: false }))
    .toBeVisible();
  expect(getText).toHaveBeenCalledWith(
    {
      sref: "Micah 6:8",
      versions: ["primary"],
      returnFormat: "default",
    },
    expect.any(AbortSignal),
  );
  expect(fetchMock).not.toHaveBeenCalled();
});

test("invalid acquired data leaves an error state and publishes its cause", async () => {
  const element = new SefariaTextSegment();
  const errors = vi.fn();
  element.addEventListener("sefaria-text-segment-error", errors);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: {
      getText: async () => ({
        payload: { versions: [{ text: 42 }] },
        status: 200,
      }),
    },
  };
  document.body.append(element);

  await vi.waitFor(() => {
    expect(element.status).toBe("error");
  });
  expect(element.shadowRoot?.querySelector('[role="alert"]')).not.toBeNull();
  expect(element.shadowRoot?.textContent).not.toContain("Loading Micah 6:8");
  expect(errors).toHaveBeenCalledTimes(1);
  expect(errors.mock.calls[0]?.[0].detail.error).toBeInstanceOf(Error);
});

test("reports an unsupported explicit loader without browser fallback", async () => {
  const fetchMock = vi.fn<typeof fetch>();
  const listener = vi.fn<(event: Event) => void>();
  vi.stubGlobal("fetch", fetchMock);
  const screen = render(html`
    <sefaria-text-segment
      @sefaria-text-segment-error=${listener}
      sref="Micah 6:8"
      .source=${{
        kind: "custom",
        loader: {},
      }}
    ></sefaria-text-segment>
  `);

  await expect
    .element(screen.getByRole("alert"))
    .toHaveTextContent("This content couldn't be loaded.");
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: {
      error: { message: expect.stringContaining("does not support text") },
    },
  });
  expect(fetchMock).not.toHaveBeenCalled();
});

test("invalid supplied data supersedes pending live work without fallback", async () => {
  let resolveRequest!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      await new Promise<Response>((resolve) => {
        resolveRequest = resolve;
      }),
  );
  const source: SefariaDataSource = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: fetchMock }),
  };
  const element = new SefariaTextSegment();
  element.sref = "Micah 6:8";
  element.source = source;
  document.body.append(element);
  await element.updateComplete;
  expect(fetchMock).toHaveBeenCalledTimes(1);

  element.data = { versions: [{ text: 42 }] } as never;
  await element.updateComplete;

  expect(element.shadowRoot?.querySelector('[role="alert"]')).not.toBeNull();
  resolveRequest(jsonResponse(textPayload()));
  await new Promise((resolve) => setTimeout(resolve));
  await element.updateComplete;
  expect(element.shadowRoot?.textContent).not.toContain("הִגִּיד");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("reconnect resumes an interrupted load without accepting the old completion", async () => {
  const resolvers: Array<(response: Response) => void> = [];
  const fetchMock = vi.fn<typeof fetch>(
    async () =>
      await new Promise<Response>((resolve) => {
        resolvers.push(resolve);
      }),
  );
  const element = new SefariaTextSegment();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: fetchMock }),
  };
  document.body.append(element);
  await element.updateComplete;
  expect(fetchMock).toHaveBeenCalledTimes(1);

  element.remove();
  document.body.append(element);
  await new Promise((resolve) => setTimeout(resolve));
  await element.updateComplete;
  expect(fetchMock).toHaveBeenCalledTimes(2);

  resolvers[0]?.(jsonResponse(textPayload()));
  await new Promise((resolve) => setTimeout(resolve));
  expect(element.shadowRoot?.textContent).not.toContain("הִגִּיד");

  resolvers[1]?.(jsonResponse(textPayload()));
  await new Promise((resolve) => setTimeout(resolve, 100));
  await element.updateComplete;
  expect(element.shadowRoot?.textContent).toContain("הִגִּיד");
});

test("detached input changes reconcile exactly once after reconnect", async () => {
  const getText = vi.fn(async () => ({
    payload: textPayload(),
    status: 200,
  }));
  const element = new SefariaTextSegment();
  element.data = textPayload();
  document.body.append(element);
  await element.updateComplete;
  element.remove();

  element.data = undefined;
  element.sref = "Micah 6:9";
  element.source = {
    kind: "custom",
    loader: { getText },
  };
  await element.updateComplete;
  expect(getText).not.toHaveBeenCalled();

  document.body.append(element);
  await vi.waitFor(() => {
    expect(getText).toHaveBeenCalledTimes(1);
  });
  expect(getText).toHaveBeenCalledWith(
    expect.objectContaining({ sref: "Micah 6:9" }),
    expect.any(AbortSignal),
  );
});

test("preserves a network failure cause and does not retry it on reconnect", async () => {
  const failure = new TypeError("network unavailable");
  const fetchMock = vi.fn<typeof fetch>(async () => {
    throw failure;
  });
  const element = new SefariaTextSegment();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: fetchMock }),
  };
  const errors: unknown[] = [];
  element.addEventListener("sefaria-text-segment-error", (event) => {
    errors.push(
      (event as CustomEvent<{ readonly error: unknown }>).detail.error,
    );
  });
  document.body.append(element);
  await new Promise((resolve) => setTimeout(resolve));
  await element.updateComplete;

  expect(
    element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
  ).toContain("This content couldn't be loaded.");
  expect(element.shadowRoot?.textContent).not.toContain(failure.message);
  expect(errors).toEqual([failure]);
  expect(fetchMock).toHaveBeenCalledTimes(1);

  element.remove();
  document.body.append(element);
  await new Promise((resolve) => setTimeout(resolve));
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("keeps acquired text only when the failed reload requests the same reference", async () => {
  const body = { error: "Micah ends before that passage." };
  const fetch = vi
    .fn<typeof globalThis.fetch>(async () => jsonResponse(body, 404))
    .mockImplementationOnce(async () => jsonResponse(textPayload()));
  const element = new SefariaTextSegment();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch }),
  };
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-text-segment-error", listener);
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  const original = element.shadowRoot?.querySelector("article")?.textContent;
  expect(original).toBeTruthy();

  element.versionTitle = "Another edition";
  await vi.waitFor(() => {
    expect(listener).toHaveBeenCalledTimes(1);
    expect(element.status).toBe("error");
    expect(element.shadowRoot?.querySelector("article")?.textContent).toBe(
      original,
    );
    expect(
      element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
    ).toContain(body.error);
  });
  element.sref = "Micah 6:9";
  await vi.waitFor(() => {
    expect(listener).toHaveBeenCalledTimes(2);
    expect(element.status).toBe("error");
    expect(element.shadowRoot?.querySelector("article")).toBeNull();
    expect(
      element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
    ).toContain(body.error);
  });
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("a rejection does not publish when the reference changes while its details are read", async () => {
  const element = new SefariaTextSegment();
  let releaseUpdates!: () => void;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(stream) {
        releaseUpdates = holdUpdates(element);
        element.sref = "Micah 6:7";
        stream.enqueue(new TextEncoder().encode("{}"));
        stream.close();
      },
    },
    { highWaterMark: 0 },
  );
  const getText = vi
    .fn(async () => ({ status: 200, payload: textPayload() }))
    .mockRejectedValueOnce(
      new SefariaContractError({
        operationId: "get-v3-texts",
        method: "GET",
        path: "/api/v3/texts/{tref}",
        status: 200,
        issues: [],
        response: new Response(body, {
          headers: { "content-type": "application/json" },
        }),
      }),
    );
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-text-segment-error", listener);
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getText } };
  document.body.append(element);

  await vi.waitFor(() => expect(element.sref).toBe("Micah 6:7"));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(listener).not.toHaveBeenCalled();
  releaseUpdates();
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(getText).toHaveBeenCalledTimes(2);
  expect(listener).not.toHaveBeenCalled();
});

test.each(["text-segment", "bilingual-segment", "source-card"] as const)(
  "reports a schema-valid but unrenderable HTTP 200 in %s",
  async (kind) => {
    const body = textPayload();
    const primary = body.versions.find((version) => version.isPrimary);
    if (primary === undefined) throw new Error("Missing primary fixture.");
    body.versions.push({ ...primary, versionTitle: "Another primary" });
    const fetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(JSON.stringify(body), {
          headers: {
            "content-type": "application/json",
            "x-sefaria-key-status": "not_accepted",
          },
        }),
    );
    const element = document.createElement(`sefaria-${kind}`);
    const listener = vi.fn<(event: Event) => void>();
    element.addEventListener(`sefaria-${kind}-error`, listener);
    element.sref = "Micah 6:8";
    element.source = {
      kind: "client",
      client: createSefariaClient({ cache: false, fetch }),
    };
    document.body.append(element);
    await vi.waitFor(() => {
      expect(element.status).toBe("error");
      expect(
        element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
      ).toContain("HTTP 200");
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      detail: { status: 200, body, keyStatus: "not_accepted" },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

test("reports the ignored key on failure and warns only once across successful elements", async () => {
  const keyStatus = "not_accepted";
  const respond = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "content-type": "application/json",
        "x-sefaria-key-status": keyStatus,
      },
    });
  const body = { error: "Unknown passage." };
  const fetch = vi
    .fn<typeof globalThis.fetch>(async () => respond(textPayload(), 200))
    .mockImplementationOnce(async () => respond(body, 404));
  const source: SefariaDataSource = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch }),
  };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const errors = vi.fn<(event: Event) => void>();
  const failed = new SefariaTextSegment();
  failed.addEventListener("sefaria-text-segment-error", errors);
  try {
    failed.sref = "Micah 99:1";
    failed.source = source;
    document.body.append(failed);
    await vi.waitFor(() => expect(errors).toHaveBeenCalledTimes(1));
    expect(errors.mock.calls[0]?.[0]).toMatchObject({
      detail: { status: 404, body, keyStatus },
    });
    expect(warn).not.toHaveBeenCalled();

    const text = new SefariaTextSegment();
    const bilingual = new SefariaBilingualSegment();
    text.addEventListener("sefaria-text-segment-error", errors);
    bilingual.addEventListener("sefaria-bilingual-segment-error", errors);
    for (const element of [text, bilingual]) {
      element.sref = "Micah 6:8";
      element.source = source;
      document.body.append(element);
      await vi.waitFor(() => expect(element.status).toBe("ready"));
    }
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("did not accept"),
    );
    expect(errors).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(3);
  } finally {
    warn.mockRestore();
  }
});

test("keeps malformed JSON diagnostics out of the alert without losing the contract error", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(
    async () =>
      new Response("{", {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
  );
  const element = new SefariaTextSegment();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-text-segment-error", listener);
  element.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch }),
  };
  element.sref = "Micah 6:8";
  document.body.append(element);
  await vi.waitFor(() => {
    expect(listener).toHaveBeenCalledTimes(1);
    expect(
      element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
    ).toContain("HTTP 404");
  });
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: { status: 404, error: expect.any(SefariaContractError) },
  });
  expect(listener.mock.calls[0]?.[0]).not.toHaveProperty("detail.body");
});

test.each([
  {
    name: "available JSON",
    body: { error: "A private gateway diagnostic." },
    includeBody: true,
  },
  {
    name: "oversized JSON",
    body: { error: "x".repeat(64 * 1024) },
    includeBody: false,
  },
])(
  "reports an undocumented HTTP failure with $name",
  async ({ body, includeBody }) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      jsonResponse(body, 502),
    );
    const element = new SefariaTextSegment();
    const listener = vi.fn<(event: Event) => void>();
    element.addEventListener("sefaria-text-segment-error", listener);
    element.source = {
      kind: "client",
      client: createSefariaClient({ cache: false, fetch }),
    };
    element.sref = "Micah 6:8";
    document.body.append(element);

    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
      const alert = element.shadowRoot?.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain("HTTP 502");
      expect(alert?.textContent).not.toContain(body.error);
    });
    const event = listener.mock.calls[0]?.[0];
    expect(event).toMatchObject({
      detail: { status: 502, error: expect.any(SefariaContractError) },
    });
    if (includeBody) expect(event).toHaveProperty("detail.body", body);
    else expect(event).not.toHaveProperty("detail.body");
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);
