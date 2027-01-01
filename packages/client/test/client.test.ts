import { createClient } from "@hey-api/client-fetch";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import {
  ai,
  calendars,
  createSefariaClient,
  index,
  lexicon,
  misc,
  ref,
  related,
  sheets,
  text,
  topic,
  type SefariaClientOptions,
} from "../src/index.js";
import { SefariaContractError } from "../src/contract-error.js";
import { createSefariaResponseCache } from "../src/response-cache.js";
import {
  validateResponse,
  type ResponseValidatorLookup,
} from "../src/validation.js";
import knnBasicFixture from "./fixtures/knn-search-basic-2026-12-20.json" with { type: "json" };
import knnFilteredEmptyFixture from "./fixtures/knn-search-filtered-empty-2026-12-20.json" with { type: "json" };
import knnKeyRequiredFixture from "./fixtures/knn-search-key-required-2026-12-20.json" with { type: "json" };
import knnLinkedFixture from "./fixtures/knn-search-linked-2026-12-20.json" with { type: "json" };
import knnLinkedNoTextFixture from "./fixtures/knn-search-linked-no-text-2026-12-20.json" with { type: "json" };
import knnMissingQueryFixture from "./fixtures/knn-search-missing-query-2026-12-20.json" with { type: "json" };
import lexiconEntryFixture from "./fixtures/lexicon-entry-bdb-2026-11-12.json" with { type: "json" };
import linksPreviewFixture from "./fixtures/links-connections-preview-2026-09-06.json" with { type: "json" };
import relatedErrorFixture from "./fixtures/related-error-2026-12-20.json" with { type: "json" };
import relatedSheetLinksFixture from "./fixtures/related-sheet-links-2026-12-20.json" with { type: "json" };
import relatedSheetViaFixture from "./fixtures/related-sheet-via-2026-12-20.json" with { type: "json" };
import sheetsRefViaFixture from "./fixtures/sheets-ref-via-2026-12-20.json" with { type: "json" };

const { getIndexV2, getShape } = index;
const { getAsyncTaskStatus, getImgGen, postFindRefs } = misc;
const { getRef } = ref;
const { getLinks, getRelated } = related;
const { getSheetsByRef } = sheets;
const { getTextVersions, getV3Texts } = text;
const { getAllTopics } = topic;

function jsonResponse(
  body: unknown,
  status = 200,
  init: Omit<ResponseInit, "status"> = {},
): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...init.headers,
    },
  });
}

describe("generated Sefaria SDK", () => {
  it("preserves the captured raw lexicon entry through an encoded SDK request", async () => {
    const path = {
      lexicon: lexiconEntryFixture.entry.parent_lexicon,
      headword: "\uFB2F\u05D1",
    };
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(lexiconEntryFixture),
    );
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: fetchMock,
      cache: false,
    });
    const result = await lexicon.getLexiconEntry({ client, path });
    expect(result.data).toEqual(lexiconEntryFixture);
    const request = fetchMock.mock.calls[0]?.[0];
    expect(request instanceof Request ? request.url : String(request)).toBe(
      `https://example.test/api/lexicon-entry/${encodeURIComponent(path.lexicon)}/${encodeURIComponent(path.headword)}`,
    );
  });

  it.each([404, 409])(
    "preserves a documented lexicon HTTP %i as a typed error",
    async (status) => {
      const body = {
        error:
          status === 404
            ? "Entry not found."
            : "More than one entry currently matches this headword.",
      };
      const client = createSefariaClient({
        fetch: async () => jsonResponse(body, status),
        cache: false,
      });
      const result = await lexicon.getLexiconEntry({
        client,
        path: { lexicon: "BDB Dictionary", headword: "missing" },
      });
      expect(result.error).toEqual(body);
      expect(result.data).toBeUndefined();
      expect(result.response.status).toBe(status);
    },
  );

  it.each([
    {
      status: 200,
      body: { entry: [], content_attr_names: [3] },
      paths: ["/entry", "/content_attr_names/0"],
    },
    { status: 404, body: { error: 3 }, paths: ["/error"] },
    { status: 409, body: { error: 3 }, paths: ["/error"] },
  ])(
    "rejects malformed lexicon HTTP $status with structured paths and metadata",
    async ({ status, body, paths }) => {
      const response = jsonResponse(body, status, {
        headers: { "x-source": "lexicon-regression" },
      });
      const client = createSefariaClient({
        fetch: async () => response,
        cache: false,
      });
      await expect(
        lexicon.getLexiconEntry({
          client,
          path: { lexicon: "BDB Dictionary", headword: "missing" },
        }),
      ).rejects.toMatchObject({
        operationId: "get-lexicon-entry",
        status,
        response,
        issues: paths.map((instancePath) =>
          expect.objectContaining({ instancePath }),
        ),
      });
    },
  );

  it("preserves a calendar invalid-parameter JSON response as HTTP 200 data", async () => {
    const body = { error: "'Diaspora' parameter must be 1 or 0." };
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: async () => jsonResponse(body),
      cache: false,
    });

    const result = await calendars.getCalendarParashaTopic({
      client,
      query: { diaspora: "0" },
    });

    expect(result.data).toEqual(body);
    expect(result.error).toBeUndefined();
    expect(result.response?.status).toBe(200);
  });

  it("passes the reviewed Israel parasha choice as a query parameter", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse({ title: { en: "Parashat Hashavua" }, ref: "Micah 6:8" }),
    );
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: fetchMock,
      cache: false,
    });

    const result = await calendars.getCalendarParashaTopic({
      client,
      query: { diaspora: "0" },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const request = fetchMock.mock.calls[0]?.[0];
    expect(
      new URL(
        request instanceof Request ? request.url : String(request),
      ).searchParams.get("diaspora"),
    ).toBe("0");
    expect(result.data).toMatchObject({ ref: "Micah 6:8" });
  });

  it.each([
    "/api/async/{task_id}",
    "/api/sheets/modified/{sheet_id}/{timestamp}",
    "/api/texts/random",
    "/api/texts/random-by-topic",
  ])("bypasses the response cache for dynamic GET %s", async (path) => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse({}));
    const cache = createSefariaResponseCache(fetchMock);
    const firstRequest = new Request("https://example.test/dynamic");
    const first = await cache.fetch(firstRequest);
    await cache.admit(first, firstRequest, path);

    await cache.fetch(new Request("https://example.test/dynamic"));

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("caches validated public-data GET responses by default", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse([], 200, { headers: { "x-cache-test": "network" } }),
    );
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: fetchMock,
    });

    const first = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });
    const second = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(first.data).toEqual([]);
    expect(second.data).toEqual([]);
    expect(first.response).not.toBe(second.response);
    expect(second.response?.headers.get("x-cache-test")).toBe("network");
  });

  it("caches newly covered JSON and PNG operations", async () => {
    const png = [137, 80, 78, 71, 13, 10, 26, 10];
    let requestCount = 0;
    const fetchMock: typeof fetch = async (request) => {
      requestCount += 1;
      const url = request instanceof Request ? request.url : String(request);
      return url.includes("/api/img-gen/")
        ? new Response(new Uint8Array(png), {
            headers: { "content-type": "image/png" },
          })
        : jsonResponse([]);
    };
    const client = createSefariaClient({ fetch: fetchMock });

    await getAllTopics({ client });
    await getAllTopics({ client });
    const firstImage = await getImgGen({
      client,
      path: { tref: "Micah 6:8" },
    });
    const secondImage = await getImgGen({
      client,
      path: { tref: "Micah 6:8" },
    });

    expect(requestCount).toBe(2);
    expect(firstImage.data).toBeInstanceOf(Blob);
    expect(secondImage.data).toBeInstanceOf(Blob);
    expect(await (secondImage.data as Blob).text()).toBe(
      new TextDecoder().decode(new Uint8Array(png)),
    );
    expect(firstImage.response).not.toBe(secondImage.response);
  });

  it("rejects a non-PNG image response before returning a blob", async () => {
    const client = createSefariaClient({
      cache: false,
      fetch: async () =>
        new Response("not an image", {
          headers: { "content-type": "text/plain" },
        }),
    });

    await expect(
      getImgGen({ client, path: { tref: "Micah 6:8" } }),
    ).rejects.toMatchObject({
      issues: [expect.objectContaining({ keyword: "content-type" })],
    });
  });

  it("returns independent parsed data for each cache hit", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse([
        {
          title: "Genesis",
          versionTitle: "Original",
          versionSource: null,
          language: "he",
          status: null,
        },
      ]),
    );
    const client = createSefariaClient({ fetch: fetchMock });
    const first = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });
    if (!Array.isArray(first.data)) {
      throw new Error("Expected a versions array.");
    }
    first.data[0]!.versionTitle = "Mutated caller value";

    const second = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(Array.isArray(second.data) && second.data[0]?.versionTitle).toBe(
      "Original",
    );
  });

  it("can disable caching and clear a configured cache", async () => {
    const disabledFetch = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const disabled = createSefariaClient({
      fetch: disabledFetch,
      cache: false,
    });

    await getTextVersions({
      client: disabled,
      path: { tref: "Genesis 1:1" },
    });
    await getTextVersions({
      client: disabled,
      path: { tref: "Genesis 1:1" },
    });
    disabled.clearCache();

    expect(disabledFetch).toHaveBeenCalledTimes(2);

    const cachedFetch = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const cached = createSefariaClient({ fetch: cachedFetch });
    await getTextVersions({
      client: cached,
      path: { tref: "Genesis 1:1" },
    });
    cached.clearCache();
    await getTextVersions({
      client: cached,
      path: { tref: "Genesis 1:1" },
    });

    expect(cachedFetch).toHaveBeenCalledTimes(2);
  });

  it("separates cached request keys", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: fetchMock,
    });

    for (const tref of ["Micah 6:8", "Micah 6:9", "Micah 6:8", "Micah 6:9"]) {
      await getTextVersions({ client, path: { tref } });
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("evicts cached responses at the entry limit", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: fetchMock,
      cache: { maxEntries: 1 },
    });

    for (const tref of ["Micah 6:8", "Micah 6:9", "Micah 6:8", "Micah 6:8"]) {
      await getTextVersions({ client, path: { tref } });
    }
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("expires cached responses without extending TTL on a cache hit", async () => {
    let now = 1_000;
    // LRU captures the performance object at import and briefly memoizes now().
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    onTestFinished(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      clock.mockRestore();
    });
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: fetchMock,
      cache: { ttlMs: 20 },
    });

    await getTextVersions({ client, path: { tref: "Micah 6:8" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now += 19;
    await vi.advanceTimersByTimeAsync(19);
    await getTextVersions({ client, path: { tref: "Micah 6:8" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    now += 2;
    await vi.advanceTimersByTimeAsync(2);
    await getTextVersions({ client, path: { tref: "Micah 6:8" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await getTextVersions({ client, path: { tref: "Micah 6:8" } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache responses exceeding the body-size limit", async () => {
    const oversizedFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse([
        {
          title: "Micah",
          versionTitle: "Too large",
          versionSource: null,
          language: "he",
          status: null,
        },
      ]),
    );
    const byteBounded = createSefariaClient({
      fetch: oversizedFetch,
      cache: { maxBytes: 1 },
    });
    await getTextVersions({
      client: byteBounded,
      path: { tref: "Micah 6:8" },
    });
    await getTextVersions({
      client: byteBounded,
      path: { tref: "Micah 6:8" },
    });
    expect(oversizedFetch).toHaveBeenCalledTimes(2);
  });

  it("does not cache negative, error, polling, or restrictive responses", async () => {
    const negativeFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({ is_ref: false }),
    );
    const negativeClient = createSefariaClient({ fetch: negativeFetch });
    await getRef({ client: negativeClient, path: { tref: "Missing" } });
    await getRef({ client: negativeClient, path: { tref: "Missing" } });
    expect(negativeFetch).toHaveBeenCalledTimes(2);

    const errorFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({ error: "missing" }),
    );
    const errorClient = createSefariaClient({ fetch: errorFetch });
    await getTextVersions({
      client: errorClient,
      path: { tref: "Missing" },
    });
    await getTextVersions({
      client: errorClient,
      path: { tref: "Missing" },
    });
    expect(errorFetch).toHaveBeenCalledTimes(2);

    const pollingFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse({
        task_id: "task",
        state: "SUCCESS",
        ready: true,
        result: {},
      }),
    );
    const pollingClient = createSefariaClient({ fetch: pollingFetch });
    await getAsyncTaskStatus({
      client: pollingClient,
      path: { task_id: "task" },
    });
    await getAsyncTaskStatus({
      client: pollingClient,
      path: { task_id: "task" },
    });
    expect(pollingFetch).toHaveBeenCalledTimes(2);

    const privateFetch = vi.fn<typeof fetch>(async () =>
      jsonResponse([], 200, {
        headers: { "cache-control": "private, max-age=600" },
      }),
    );
    const privateClient = createSefariaClient({ fetch: privateFetch });
    await getTextVersions({
      client: privateClient,
      path: { tref: "Genesis 1:1" },
    });
    await getTextVersions({
      client: privateClient,
      path: { tref: "Genesis 1:1" },
    });
    expect(privateFetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["malformed age", { "cache-control": "max-age=600", age: "unknown" }],
    ["multi-valued age", { "cache-control": "max-age=600", age: "0, 1" }],
    ["expired age", { "cache-control": "max-age=60", age: "60" }],
    ["zero max-age", { "cache-control": "max-age=0" }],
  ])("does not cache responses with %s", async (_name, headers) => {
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse([], 200, { headers }),
    );
    const client = createSefariaClient({ fetch: fetchMock });

    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });
    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("resolves the global fetch implementation when each request starts", async () => {
    const originalFetch = globalThis.fetch;
    const lateFetch = vi.fn<typeof fetch>(async () => jsonResponse([]));
    Object.defineProperty(globalThis, "fetch", {
      configurable: true,
      value: undefined,
      writable: true,
    });

    try {
      const cached = createSefariaClient({
        baseUrl: "https://example.test",
      });
      const uncached = createSefariaClient({
        baseUrl: "https://example.test",
        cache: false,
      });
      globalThis.fetch = lateFetch;

      await getTextVersions({
        client: cached,
        path: { tref: "Genesis 1:1" },
      });
      await getTextVersions({
        client: uncached,
        path: { tref: "Exodus 1:1" },
      });

      expect(lateFetch).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("checks the current abort signal on a cache hit", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = createSefariaClient({ fetch: fetchMock });
    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    const controller = new AbortController();
    const abort = new DOMException("cancelled cached read", "AbortError");
    controller.abort(abort);

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
        signal: controller.signal,
      }),
    ).rejects.toBe(abort);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not repopulate after clear while a response is pending", async () => {
    let resolveFetch!: (response: Response) => void;
    const firstResponse = new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(async () => await firstResponse)
      .mockImplementationOnce(async () => jsonResponse([]));
    const client = createSefariaClient({ fetch: fetchMock });

    const pending = getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    client.clearCache();
    resolveFetch(jsonResponse([]));
    await pending;
    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("bypasses requests carrying authorization", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = createSefariaClient({ fetch: fetchMock });

    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
      headers: { authorization: "Bearer secret" },
    });
    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
      headers: { authorization: "Bearer secret" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid cache limits", () => {
    expect(() => createSefariaClient({ cache: { ttlMs: 0 } })).toThrowError(
      TypeError,
    );
    expect(() =>
      createSefariaClient({ cache: { maxEntries: Number.NaN } }),
    ).toThrowError(TypeError);
    expect(() => createSefariaClient({ cache: { maxBytes: -1 } })).toThrowError(
      TypeError,
    );
  });

  it("returns a validated documented success payload", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse([]));
    const client = createSefariaClient({ fetch: fetchMock });

    const result = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    expect(result.data).toEqual([]);
    expect(result.error).toBeUndefined();
    expect(result.response?.status).toBe(200);
  });

  it("rejects clients not returned by createSefariaClient", async () => {
    const unsafeClient = createClient({
      fetch: async () => jsonResponse([]),
    });

    expect(() =>
      getTextVersions({
        // @ts-expect-error Runtime callers can still supply untyped JavaScript.
        client: unsafeClient,
        path: { tref: "Genesis 1:1" },
      }),
    ).toThrow("Generated Sefaria SDK functions require createSefariaClient().");

    const validClient = createSefariaClient({
      fetch: async () => jsonResponse([]),
    });
    const inheritedBrand = Object.create(validClient, {
      get: {
        value: async () => ({ data: { unvalidated: true } }),
      },
    }) as {
      get: () => Promise<{ data: unknown }>;
    };

    expect(() =>
      getTextVersions({
        // @ts-expect-error Runtime callers can still supply untyped JavaScript.
        client: inheritedBrand,
        path: { tref: "Genesis 1:1" },
      }),
    ).toThrow("Generated Sefaria SDK functions require createSefariaClient().");
  });

  it("forces fields responses and generated validators at runtime", async () => {
    const replacementValidator = vi.fn(() => {
      throw new Error("caller validator ran");
    });
    const replacementTransformer = vi.fn(async () => ({
      malformed: true,
    }));
    const client = createSefariaClient({
      fetch: async () => jsonResponse([]),
    });

    const styledResult = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
      // @ts-expect-error Untyped JavaScript callers can still pass this option.
      responseStyle: "data",
    });
    const validatedResult = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
      // @ts-expect-error Untyped JavaScript callers can still pass this option.
      responseValidator: replacementValidator,
    });
    const parsedResult = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
      // @ts-expect-error Untyped JavaScript callers can still pass this option.
      parseAs: "text",
    });
    const transformedResult = await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
      // @ts-expect-error Untyped JavaScript callers can still pass this option.
      responseTransformer: replacementTransformer,
    });

    expect(styledResult.data).toEqual([]);
    expect(validatedResult.data).toEqual([]);
    expect(parsedResult.data).toEqual([]);
    expect(transformedResult.data).toEqual([]);
    expect(replacementValidator).not.toHaveBeenCalled();
    expect(replacementTransformer).not.toHaveBeenCalled();
  });

  it("keeps a validated documented HTTP error as a typed error result", async () => {
    const body = {
      error: "with_text is not supported for whole-book refs.",
      ref: "Genesis",
    };
    const client = createSefariaClient({
      fetch: async () => jsonResponse(body, 400),
    });

    const result = await getLinks({
      client,
      path: { tref: "Genesis" },
    });

    expect(result.data).toBeUndefined();
    expect(result.error).toEqual(body);
    expect(result.response?.status).toBe(400);
  });

  it("uses the configurable baseUrl and injected fetch", async () => {
    let requestedUrl = "";
    const options: SefariaClientOptions = {
      baseUrl: "https://example.test/root",
      fetch: async (request) => {
        requestedUrl =
          request instanceof Request ? request.url : request.toString();
        return jsonResponse([]);
      },
    };
    const client = createSefariaClient(options);

    await getTextVersions({
      client,
      path: { tref: "Genesis 1:1" },
    });

    expect(requestedUrl).toBe(
      "https://example.test/root/api/texts/versions/Genesis%201%3A1",
    );
  });

  it("serializes and validates find-refs submission and task polling", async () => {
    const requests: { url: string; method: string; body: string | null }[] = [];
    const responses = [
      jsonResponse({ task_id: "task" }, 202),
      jsonResponse({
        task_id: "task",
        state: "SUCCESS",
        ready: true,
        result: {
          title: { results: [], refData: {} },
          body: { results: [], refData: {} },
        },
      }),
    ];
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: async (request, init) => {
        const normalized =
          request instanceof Request ? request : new Request(request, init);
        requests.push({
          url: normalized.url,
          method: normalized.method,
          body: await normalized.clone().text(),
        });
        const response = responses.shift();
        if (response === undefined) {
          throw new Error("Unexpected request.");
        }
        return response;
      },
    });

    await postFindRefs({
      client,
      query: { with_text: "0", debug: "0", max_segments: 20 },
      body: {
        text: { title: "Demo", body: "Genesis 1:1" },
        lang: "en",
      },
    });
    await getAsyncTaskStatus({
      client,
      path: { task_id: "task" },
    });

    expect(requests).toEqual([
      {
        url: "https://example.test/api/find-refs?with_text=0&debug=0&max_segments=20",
        method: "POST",
        body: JSON.stringify({
          text: { title: "Demo", body: "Genesis 1:1" },
          lang: "en",
        }),
      },
      {
        url: "https://example.test/api/async/task",
        method: "GET",
        body: "",
      },
    ]);
  });

  it("encodes getRef paths and validates its response", async () => {
    let requestedUrl = "";
    const body = {
      is_ref: true,
      normalized: "Sheet 643492",
      hebrew: "Sheet",
      url_ref: "Sheet.643492",
      index_title: "Sheet",
      node_type: "SheetNode",
      navigation_refs: {
        shortest_path_to_root: ["Sheet"],
        first_subref: "Sheet 643492:1",
        last_subref: "Sheet 643492:22",
      },
      sheet_id: 643492,
    };
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: async (request) => {
        requestedUrl =
          request instanceof Request ? request.url : request.toString();
        return jsonResponse(body);
      },
    });

    const result = await getRef({
      client,
      path: { tref: "Sheet 643492" },
    });

    expect(requestedUrl).toBe("https://example.test/api/ref/Sheet%20643492");
    expect(result.data).toEqual(body);
  });

  it("serializes repeatable v3 versions, link categories, and shape flags", async () => {
    const requestedUrls: string[] = [];
    const client = createSefariaClient({
      baseUrl: "https://example.test",
      fetch: async (request) => {
        requestedUrls.push(
          request instanceof Request ? request.url : request.toString(),
        );
        return requestedUrls.length === 1
          ? jsonResponse({ error: "fixture" }, 400)
          : jsonResponse({ error: "fixture" });
      },
    });

    await getV3Texts({
      client,
      path: { tref: "Genesis 1:1" },
      query: { version: ["hebrew", "english|Test Version"] },
    });
    await getShape({
      client,
      path: { title: "Tanakh" },
      query: { dependents: "1" },
    });
    await getLinks({
      client,
      path: { tref: "Genesis 1:1" },
      query: {
        category: ["Commentary", "Midrash"],
        with_text: "0",
      },
    });

    expect(requestedUrls).toEqual([
      "https://example.test/api/v3/texts/Genesis%201%3A1?version=hebrew&version=english%7CTest%20Version",
      "https://example.test/api/shape/Tanakh?dependents=1",
      "https://example.test/api/links/Genesis%201%3A1?category=Commentary&category=Midrash&with_text=0",
    ]);
  });

  it("returns HTTP 200 versions and links errors through their response unions", async () => {
    const bodies = [
      { error: "invalid text reference" },
      { error: "invalid link reference" },
    ];
    const client = createSefariaClient({
      fetch: async () => jsonResponse(bodies.shift()),
    });

    const versions = await getTextVersions({
      client,
      path: { tref: "Invalid" },
    });
    const links = await getLinks({
      client,
      path: { tref: "Invalid" },
    });

    expect(versions.data).toEqual({ error: "invalid text reference" });
    expect(links.data).toEqual({ error: "invalid link reference" });
  });

  it("returns an HTTP 200 index error as its documented response union", async () => {
    const body = { error: "No book named 'Missing'." };
    const client = createSefariaClient({
      fetch: async () => jsonResponse(body),
    });

    const result = await getIndexV2({
      client,
      path: { title: "Missing" },
    });

    expect(result.data).toEqual(body);
    expect(result.error).toBeUndefined();
  });

  it("accepts nullable version metadata returned by the versions endpoint", async () => {
    const body = [
      {
        title: "Rashi on Genesis",
        versionTitle: "test",
        versionSource: null,
        language: "he",
        status: null,
      },
    ];
    const client = createSefariaClient({
      fetch: async () => jsonResponse(body),
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Rashi on Genesis" },
      }),
    ).resolves.toMatchObject({ data: body });
  });

  it("rejects malformed JSON without consuming the original response", async () => {
    const response = new Response("{", {
      status: 200,
      statusText: "OK",
      headers: {
        "content-type": "application/json",
        "x-contract-test": "malformed",
      },
    });
    const client = createSefariaClient({
      fetch: async () => response,
    });

    try {
      await getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
      });
      throw new Error("Expected malformed JSON to reject.");
    } catch (error) {
      expect(error).toBeInstanceOf(SefariaContractError);
      if (!(error instanceof SefariaContractError)) {
        throw error;
      }
      expect(error).toMatchObject({
        operationId: "get-versions",
        method: "GET",
        path: "/api/texts/versions/{tref}",
        status: 200,
        issues: [{ instancePath: "", keyword: "invalid-json" }],
        response,
      });
      expect(error.response.statusText).toBe("OK");
      expect(error.response.headers.get("x-contract-test")).toBe("malformed");
      expect(await error.response.text()).toBe("{");
    }
  });

  it("rejects a documented error whose JSON body violates its schema", async () => {
    const response = jsonResponse({ error: 400, ref: "Genesis" }, 400);
    const client = createSefariaClient({
      fetch: async () => response,
    });

    await expect(
      getLinks({
        client,
        path: { tref: "Genesis" },
      }),
    ).rejects.toMatchObject({
      operationId: "get-links",
      status: 400,
      response,
    });
  });

  it("rejects a malformed union link item with its nested path", async () => {
    const body = structuredClone(linksPreviewFixture);
    const [, item] = body;
    if (item === undefined) {
      throw new Error("Expected a second captured link.");
    }
    Reflect.set(item.collectiveTitle, "en", 5);
    const client = createSefariaClient({
      fetch: async () => jsonResponse(body),
    });

    const error = await getLinks({
      client,
      path: { tref: "Micah 6:8" },
    }).catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(SefariaContractError);
    expect(error).toMatchObject({
      operationId: "get-links",
      issues: expect.arrayContaining([
        expect.objectContaining({
          instancePath: "/1/collectiveTitle/en",
          keyword: "invalid_type",
          unionBranches: [
            { instancePath: "", index: 0, count: 2 },
            { instancePath: "/1", index: 0, count: 2 },
          ],
        }),
      ]),
    });
  });

  it("rejects non-JSON content when JSON is documented", async () => {
    const client = createSefariaClient({
      fetch: async () =>
        new Response("[]", {
          status: 200,
          headers: { "content-type": "text/plain" },
        }),
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
      }),
    ).rejects.toMatchObject({
      issues: [{ instancePath: "", keyword: "content-type" }],
    });
  });

  it("rejects a schema mismatch and leaves the original body readable", async () => {
    const response = jsonResponse({ versions: "wrong" });
    const client = createSefariaClient({
      fetch: async () => response,
    });

    try {
      await getV3Texts({
        client,
        path: { tref: "Genesis 1:1" },
      });
      throw new Error("Expected contract validation to reject.");
    } catch (error) {
      expect(error).toBeInstanceOf(SefariaContractError);
      if (!(error instanceof SefariaContractError)) {
        throw error;
      }
      expect(
        error.issues.some((issue) => issue.instancePath === "/versions"),
      ).toBe(true);
      expect(await error.response.json()).toEqual({ versions: "wrong" });
    }
  });

  it("rejects an undocumented status", async () => {
    const client = createSefariaClient({
      fetch: async () => jsonResponse({ error: "teapot" }, 418),
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
      }),
    ).rejects.toMatchObject({
      operationId: "get-versions",
      status: 418,
      issues: [{ instancePath: "", keyword: "undocumented-status" }],
    });
  });

  it("rejects a documented response when its generated validator is missing", async () => {
    const response = jsonResponse([]);
    const missing: ResponseValidatorLookup = () => undefined;

    await expect(
      validateResponse(
        {
          method: "GET",
          path: "/api/texts/versions/{tref}",
          response,
        },
        missing,
      ),
    ).rejects.toMatchObject({
      operationId: "get-versions",
      status: 200,
      issues: [{ instancePath: "", keyword: "missing-validator" }],
      response,
    });
  });

  it("propagates a network rejection unchanged", async () => {
    const failure = new TypeError("network unavailable");
    const client = createSefariaClient({
      fetch: async () => {
        throw failure;
      },
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
      }),
    ).rejects.toBe(failure);
  });

  it("preserves an abort rejection", async () => {
    const controller = new AbortController();
    const abort = new DOMException("cancelled", "AbortError");
    controller.abort(abort);
    const client = createSefariaClient({
      fetch: async (request) => {
        if (request instanceof Request && request.signal.aborted) {
          throw request.signal.reason;
        }
        return jsonResponse([]);
      },
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
        signal: controller.signal,
      }),
    ).rejects.toBe(abort);
  });

  it("preserves an abort that occurs while reading a returned response body", async () => {
    const controller = new AbortController();
    const abort = new DOMException("body cancelled", "AbortError");
    const client = createSefariaClient({
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(stream) {
              controller.abort(abort);
              stream.error(abort);
            },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
        signal: controller.signal,
      }),
    ).rejects.toBe(abort);
  });

  it("preserves a response body stream TypeError", async () => {
    const failure = new TypeError("response stream failed");
    const client = createSefariaClient({
      fetch: async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(stream) {
              stream.error(failure);
            },
          }),
          {
            status: 200,
            headers: { "content-type": "application/json" },
          },
        ),
    });

    await expect(
      getTextVersions({
        client,
        path: { tref: "Genesis 1:1" },
      }),
    ).rejects.toBe(failure);
  });
});

describe("API keys, semantic search, and related corrections", () => {
  const apiKey = "sfr_test-project-key";
  const otherApiKey = "sfr_other-project-key";
  const knnBody = {
    query: "Why do we rest on the seventh day?",
    result_limit: 3,
  };
  const originNotAllowed = {
    error:
      "This key only accepts requests from its registered domain and its subdomains, and a request without an Origin header is not one. Turn the restriction off for keys used from a server, script, app or agent.",
    code: "origin_not_allowed",
    help: "https://developers.sefaria.org/docs/how-to-get-and-use-a-sefaria-api-key#origin_not_allowed",
  };

  function requestOf(input: Parameters<typeof fetch>[0]): Request {
    return input instanceof Request ? input : new Request(input);
  }

  it("sends a configured key only in the x-api-key header", async () => {
    const requests: Request[] = [];
    const client = createSefariaClient({
      apiKey,
      cache: false,
      fetch: async (input) => {
        const request = requestOf(input);
        requests.push(request);
        return request.url.endsWith("/api/knn-search")
          ? jsonResponse(knnBasicFixture)
          : jsonResponse([]);
      },
    });

    await getTextVersions({ client, path: { tref: "Micah 6:8" } });
    const search = await ai.postKnnSearch({ client, body: knnBody });

    expect(search.data).toEqual(knnBasicFixture);
    expect(requests.map(({ headers }) => headers.get("x-api-key"))).toEqual([
      apiKey,
      apiKey,
    ]);
    expect(requests.map(({ headers }) => headers.get("authorization"))).toEqual(
      [null, null],
    );
    expect(requests.some(({ url }) => url.includes(apiKey))).toBe(false);
    expect(await requests[1]?.json()).toEqual(knnBody);
  });

  it.each([
    ["a Headers object", new Headers({ "x-api-key": otherApiKey })],
    ["a plain object", { "x-api-key": otherApiKey }],
    ["header pairs", [["x-api-key", otherApiKey]] as [string, string][]],
    // Stands in for a Headers object from another window: iterable, but not an
    // instance of this window's Headers.
    [
      "a Headers object from another window",
      {
        *[Symbol.iterator]() {
          yield ["x-api-key", otherApiKey] as [string, string];
        },
      } as unknown as Headers,
    ],
  ])(
    "lets %s replace the configured key on GET and POST",
    async (_name, headers) => {
      const requests: Request[] = [];
      const client = createSefariaClient({
        apiKey,
        cache: false,
        fetch: async (input) => {
          const request = requestOf(input);
          requests.push(request);
          return request.url.endsWith("/api/knn-search")
            ? jsonResponse(knnBasicFixture)
            : jsonResponse([]);
        },
      });

      await getTextVersions({ client, path: { tref: "Micah 6:8" }, headers });
      await ai.postKnnSearch({ client, body: knnBody, headers });

      expect(
        requests.map((request) => request.headers.get("x-api-key")),
      ).toEqual([otherApiKey, otherApiKey]);
      expect(requests[1]?.headers.get("content-type")).toBe("application/json");
    },
  );

  it("rejects invalid header pairs on GET and POST without throwing", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = createSefariaClient({
      apiKey,
      cache: false,
      fetch: fetchMock,
    });
    const headers: [string, string][] = [["bad header", "value"]];
    const calls: Promise<unknown>[] = [];

    expect(() => {
      calls.push(
        getTextVersions({ client, path: { tref: "Micah 6:8" }, headers }),
        ai.postKnnSearch({ client, body: knnBody, headers }),
      );
    }).not.toThrow();
    for (const call of calls) {
      await expect(call).rejects.toBeInstanceOf(TypeError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["without a key", undefined],
    ["with a key", "sfr_synchronous_key"],
  ])(
    "starts the fetch synchronously %s so an immediate abort still reaches it",
    async (_name, key) => {
      const fetchMock = vi.fn<typeof fetch>(
        async (input, init) =>
          new Promise<Response>((_resolve, reject) => {
            const request =
              input instanceof Request ? input : new Request(input, init);
            request.signal.addEventListener(
              "abort",
              () => reject(request.signal.reason),
              { once: true },
            );
          }),
      );
      const client = createSefariaClient({
        ...(key === undefined ? {} : { apiKey: key }),
        cache: false,
        fetch: fetchMock,
      });
      const controller = new AbortController();

      const pending = getTextVersions({
        client,
        path: { tref: "Micah 6:8" },
        signal: controller.signal,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      controller.abort(new DOMException("Stopped.", "AbortError"));

      await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    },
  );

  it("returns Sefaria's typed 401 when a required key is absent", async () => {
    const requests: Request[] = [];
    const client = createSefariaClient({
      fetch: async (input) => {
        requests.push(requestOf(input));
        return jsonResponse(knnKeyRequiredFixture, 401, {
          headers: { "www-authenticate": 'ApiKey realm="sefaria"' },
        });
      },
    });

    const result = await ai.postKnnSearch({ client, body: knnBody });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers.has("x-api-key")).toBe(false);
    expect(result.data).toBeUndefined();
    expect(result.error).toEqual(knnKeyRequiredFixture);
    expect(result.response?.status).toBe(401);
  });

  it("rejects an empty or non-string key", () => {
    expect(() => createSefariaClient({ apiKey: "" })).toThrowError(TypeError);
    expect(() =>
      createSefariaClient({ apiKey: 5 as unknown as string }),
    ).toThrowError(TypeError);
  });

  it("caches keyed public GET responses separately for each key", async () => {
    const sentKeys: (string | null)[] = [];
    const client = createSefariaClient({
      apiKey,
      fetch: async (input) => {
        sentKeys.push(requestOf(input).headers.get("x-api-key"));
        return jsonResponse([]);
      },
    });
    const path = { tref: "Micah 6:8" };
    const otherKey = { "x-api-key": otherApiKey };

    await getTextVersions({ client, path });
    await getTextVersions({ client, path });
    await getTextVersions({ client, path, headers: otherKey });
    await getTextVersions({ client, path, headers: otherKey });
    await getTextVersions({ client, path, headers: { "x-api-key": null } });

    expect(sentKeys).toEqual([apiKey, otherApiKey, null]);
  });

  it.each([
    ["ordinary", knnBasicFixture],
    ["linked-reference", knnLinkedFixture],
    ["text-free linked-reference", knnLinkedNoTextFixture],
    ["filtered empty", knnFilteredEmptyFixture],
  ])(
    "validates the captured %s semantic-search response without caching it",
    async (_name, fixture) => {
      const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(fixture));
      const client = createSefariaClient({ apiKey, fetch: fetchMock });

      const first = await ai.postKnnSearch({ client, body: knnBody });
      await ai.postKnnSearch({ client, body: knnBody });

      expect(first.data).toEqual(fixture);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it("rejects a semantic-search success without results", async () => {
    const client = createSefariaClient({
      apiKey,
      fetch: async () => jsonResponse({}),
    });

    await expect(
      ai.postKnnSearch({ client, body: knnBody }),
    ).rejects.toMatchObject({
      operationId: "post-knn-search",
      status: 200,
      issues: [expect.objectContaining({ instancePath: "/results" })],
    });
  });

  it("returns a semantic-search request failure as a typed error", async () => {
    const client = createSefariaClient({
      apiKey,
      fetch: async () => jsonResponse(knnMissingQueryFixture, 400),
    });

    const result = await ai.postKnnSearch({
      client,
      body: { result_limit: 1 } as unknown as typeof knnBody,
    });

    expect(result.error).toEqual(knnMissingQueryFixture);
    expect(result.response?.status).toBe(400);
  });

  it.each([
    [401, knnKeyRequiredFixture],
    [403, originNotAllowed],
  ])(
    "rejects a semantic-search %i key error without its help link",
    async (status, payload) => {
      const { help: _help, ...withoutHelp } = payload;
      const client = createSefariaClient({
        apiKey,
        fetch: async () => jsonResponse(withoutHelp, status),
      });

      await expect(
        ai.postKnnSearch({ client, body: knnBody }),
      ).rejects.toMatchObject({ operationId: "post-knn-search", status });
    },
  );

  it("returns the shared key-origin 403 as a typed JSON error on JSON and PNG operations", async () => {
    const client = createSefariaClient({
      apiKey,
      fetch: async () => jsonResponse(originNotAllowed, 403),
    });

    const versions = await getTextVersions({
      client,
      path: { tref: "Micah 6:8" },
    });
    const image = await getImgGen({ client, path: { tref: "Micah 6:8" } });

    expect(versions.error).toEqual(originNotAllowed);
    expect(image.error).toEqual(originNotAllowed);
    expect(image.response?.status).toBe(403);
  });

  it("rejects an edge HTML 429 as a contract mismatch that keeps Retry-After", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response("<!DOCTYPE html><title>Error 1015</title>", {
          status: 429,
          headers: {
            "content-type": "text/html; charset=UTF-8",
            "retry-after": "10",
          },
        }),
    );
    const client = createSefariaClient({ apiKey, fetch: fetchMock });

    const search = await ai.postKnnSearch({ client, body: knnBody }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(search).toBeInstanceOf(SefariaContractError);
    expect(search).toMatchObject({
      status: 429,
      issues: [expect.objectContaining({ keyword: "content-type" })],
    });
    expect(
      (search as SefariaContractError).response.headers.get("retry-after"),
    ).toBe("10");
    await expect(
      getTextVersions({ client, path: { tref: "Micah 6:8" } }),
    ).rejects.toMatchObject({
      status: 429,
      issues: [expect.objectContaining({ keyword: "undocumented-status" })],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps string, integer, and null sheet via values", async () => {
    const client = createSefariaClient({
      cache: false,
      fetch: async (input) =>
        jsonResponse(
          requestOf(input).url.includes("/api/related/")
            ? relatedSheetViaFixture
            : sheetsRefViaFixture,
        ),
    });

    const relatedResult = await getRelated({
      client,
      path: { tref: "Micah 6:8" },
    });
    const sheetsResult = await getSheetsByRef({
      client,
      path: { ref: "Micah 6:8" },
    });

    expect(relatedResult.data).toEqual(relatedSheetViaFixture);
    expect(sheetsResult.data).toEqual(sheetsRefViaFixture);
  });

  it("keeps collection-sheet links on related responses", async () => {
    const client = createSefariaClient({
      fetch: async () => jsonResponse(relatedSheetLinksFixture),
    });

    const result = await getRelated({
      client,
      path: { tref: "Micah 6:8" },
      query: { with_sheet_links: "1" },
    });

    expect(result.data).toEqual(relatedSheetLinksFixture);
  });

  it("rejects a collection-sheet link without its anchor reference", async () => {
    const sheetLink = relatedSheetLinksFixture.links.find(
      (link) => "isSheet" in link,
    ) as Record<string, unknown>;
    const { anchorRef: _anchorRef, ...withoutAnchor } = sheetLink;
    const client = createSefariaClient({
      fetch: async () =>
        jsonResponse({ ...relatedSheetLinksFixture, links: [withoutAnchor] }),
    });

    await expect(
      getRelated({
        client,
        path: { tref: "Micah 6:8" },
        query: { with_sheet_links: "1" },
      }),
    ).rejects.toMatchObject({ operationId: "get-related", status: 200 });
  });

  it("distinguishes a related HTTP 200 error from an incomplete bundle", async () => {
    const client = createSefariaClient({
      cache: false,
      fetch: async (input) =>
        jsonResponse(
          requestOf(input).url.includes("NotARealBook")
            ? relatedErrorFixture
            : {},
        ),
    });

    const result = await getRelated({
      client,
      path: { tref: "NotARealBook 1:1" },
    });

    expect(result.data).toEqual(relatedErrorFixture);
    await expect(
      getRelated({ client, path: { tref: "Micah 6:8" } }),
    ).rejects.toMatchObject({
      operationId: "get-related",
      status: 200,
    });
  });
});
