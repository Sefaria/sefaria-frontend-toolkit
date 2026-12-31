import {
  createSefariaClient,
  zCoreLinkResponse,
  zCoreV3TextsResponse,
  type CoreLinkObject,
  type CoreLinkResponse,
  type CoreV3TextsResponse,
} from "@sefaria/api-client";
import type {
  SefariaConnectionsPanel,
  SefariaReader,
  SefariaSourceCard,
} from "@sefaria/web-components";
import { beforeEach, expect, test, vi } from "vitest";

import linksFixture from "../../../packages/client/test/fixtures/links-targum-2026-08-30.json";
import contextualLinksFixture from "../../../packages/client/test/fixtures/links-connections-preview-2026-09-06.json";
import contextualSectionFixture from "../../../packages/client/test/fixtures/v3-connections-genesis-section-2026-09-06.json";
import contextualTargetFixture from "../../../packages/client/test/fixtures/v3-connections-genesis-target-2026-09-06.json";
import { v3SourceBackedPayload } from "../../../tests/compatibility/src/v3-source-backed.fixture.js";
import { startReaderWorkspace } from "./app.js";
import { startControlledReader } from "./controlled-app.js";
import "./style.css";

const parsedSource = zCoreV3TextsResponse.parse(
  v3SourceBackedPayload,
) as CoreV3TextsResponse;
const parsedLinks = zCoreLinkResponse.parse(linksFixture) as CoreLinkResponse;
const parsedContextualLinks = zCoreLinkResponse.parse(
  contextualLinksFixture,
) as CoreLinkResponse;
const parsedContextualSection = zCoreV3TextsResponse.parse(
  contextualSectionFixture,
) as CoreV3TextsResponse;
const parsedContextualTarget = zCoreV3TextsResponse.parse(
  contextualTargetFixture,
) as CoreV3TextsResponse;
if (
  !Array.isArray(parsedLinks) ||
  !parsedLinks[0] ||
  "isSheet" in parsedLinks[0]
) {
  throw new TypeError("Expected one text connection fixture.");
}
const baseLink: CoreLinkObject = parsedLinks[0];

beforeEach(() => {
  document.body.innerHTML = `<div id="reader-site">
    <header id="site-header">
      <form id="reader-form"><input name="tref" value="Micah 6:8"><button>Open</button><select id="vocalization-mode"><option value="taamim_and_nikkud">Full</option><option value="nikkud">Vowels</option><option value="none">None</option></select></form>
      <nav id="pane-path" aria-label="Open reader panes"></nav>
      <p id="status"></p><p id="bookmark-status"></p><p id="host-error" hidden></p>
    </header>
    <main id="workspace"></main>
  </div>`;
});

function sourcePayload(ref: string, sectionRef: string): CoreV3TextsResponse {
  const payload = structuredClone(parsedSource);
  const rashi = ref.startsWith("Rashi");
  Object.assign(payload, {
    ref,
    heRef: ref,
    sectionRef,
    heSectionRef: sectionRef,
    sections: rashi ? ["6", "8", "1"] : ["6", "8"],
    toSections: rashi ? ["6", "8", "1"] : ["6", "8"],
    indexTitle: rashi ? "Rashi on Micah" : "Micah",
    heIndexTitle: rashi ? "רש״י על מיכה" : "מיכה",
    title: sectionRef,
    book: rashi ? "Rashi on Micah" : "Micah",
    textDepth: rashi ? 3 : 2,
    sectionNames: rashi
      ? ["Chapter", "Verse", "Comment"]
      : ["Chapter", "Verse"],
    addressTypes: rashi
      ? ["Integer", "Integer", "Integer"]
      : ["Integer", "Integer"],
    index_offsets_by_depth: {},
    versions: payload.versions.map((version) => ({
      ...version,
      text: `Text for ${ref}`,
    })),
  });
  return payload;
}

function expandedSectionPayload(): CoreV3TextsResponse {
  const payload = sourcePayload("Micah 6", "Micah 6");
  Object.assign(payload, {
    sections: ["6"],
    toSections: ["6"],
    versions: payload.versions.map((version) => ({
      ...version,
      text: Array.from({ length: 16 }, (_, index) => `Micah 6:${index + 1}`),
    })),
  });
  return payload;
}

function linksPayload(anchorRef: string, targetRef: string): CoreLinkResponse {
  return [
    {
      ...structuredClone(baseLink),
      _id: `link-${anchorRef}`,
      anchorRef,
      anchorRefExpanded: [anchorRef],
      sourceRef: targetRef,
      ref: targetRef,
      sourceHeRef: targetRef,
      category: "Commentary",
      index_title: targetRef.split(" ")[0] ?? targetRef,
    },
  ];
}

function pagedLinksPayload(anchorRef: string, count: number): CoreLinkResponse {
  return Array.from({ length: count }, (_, index) => ({
    ...structuredClone(baseLink),
    _id: `link-${anchorRef}-${index}`,
    anchorRef,
    anchorRefExpanded: [anchorRef],
    sourceRef: `Rashi on Micah 6:8:${index + 1}`,
    ref: `Rashi on Micah 6:8:${index + 1}`,
    sourceHeRef: `Rashi on Micah 6:8:${index + 1}`,
    category: "Commentary",
    index_title: "Rashi on Micah",
  }));
}

function path(request: Request): string {
  return decodeURIComponent(new URL(request.url).pathname);
}

test("real factories keep ancestor text beside child text and child connections", async () => {
  const requests: string[] = [];
  const responses = new Map<string, unknown>([
    ["/api/v3/texts/Micah 6:8", sourcePayload("Micah 6:8", "Micah 6:8")],
    ["/api/links/Micah 6:8", linksPayload("Micah 6:8", "Rashi on Micah 6:8:1")],
    [
      "/api/v3/texts/Rashi on Micah 6:8:1",
      sourcePayload("Rashi on Micah 6:8:1", "Rashi on Micah 6:8:1"),
    ],
    [
      "/api/links/Rashi on Micah 6:8:1",
      linksPayload("Rashi on Micah 6:8:1", "Another source 1:1"),
    ],
    [
      "/api/v3/texts/Another source 1:1",
      sourcePayload("Another source 1:1", "Another source 1:1"),
    ],
    [
      "/api/links/Another source 1:1",
      linksPayload("Another source 1:1", "Further source 1:1"),
    ],
  ]);
  const client = createSefariaClient({
    cache: false,
    fetch: async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      const requestPath = path(request);
      requests.push(requestPath);
      const payload = responses.get(requestPath);
      if (payload === undefined) {
        throw new Error(`Unexpected request: ${requestPath}`);
      }
      return Response.json(payload);
    },
  });
  const demo = startReaderWorkspace(document, client);

  await demo.navigate("Micah 6:8", false);
  const rootConnection = document.querySelector<SefariaConnectionsPanel>(
    "sefaria-connections-panel",
  )!;
  rootConnection.dispatchEvent(
    new CustomEvent("sefaria-connection-select", {
      detail: {
        id: "link-Micah 6:8",
        targetRef: "Rashi on Micah 6:8:1",
      },
    }),
  );
  await vi.waitFor(() => expect(demo.view.panes).toHaveLength(3));

  expect(demo.view.panes.map((pane) => pane.kind)).toEqual([
    "source",
    "source",
    "connections",
  ]);
  expect(
    document.querySelectorAll<SefariaSourceCard>("sefaria-source-card"),
  ).toHaveLength(2);
  const paneToolbar = document.querySelector<HTMLElement>(".pane-toolbar")!;
  expect(getComputedStyle(paneToolbar).position).toBe("absolute");
  expect(paneToolbar.querySelector("button")?.textContent).toBe("×");
  expect(requests).toEqual([
    "/api/v3/texts/Micah 6:8",
    "/api/links/Micah 6:8",
    "/api/v3/texts/Rashi on Micah 6:8:1",
    "/api/links/Rashi on Micah 6:8:1",
  ]);

  document
    .querySelectorAll<SefariaConnectionsPanel>("sefaria-connections-panel")[0]!
    .dispatchEvent(
      new CustomEvent("sefaria-connection-select", {
        detail: {
          id: "link-Rashi on Micah 6:8:1",
          targetRef: "Another source 1:1",
        },
      }),
    );
  await vi.waitFor(() => expect(demo.view.panes).toHaveLength(4));

  expect(demo.view.panes.map((pane) => pane.kind)).toEqual([
    "source",
    "source",
    "source",
    "connections",
  ]);
  expect(requests).toEqual([
    "/api/v3/texts/Micah 6:8",
    "/api/links/Micah 6:8",
    "/api/v3/texts/Rashi on Micah 6:8:1",
    "/api/links/Rashi on Micah 6:8:1",
    "/api/v3/texts/Another source 1:1",
    "/api/links/Another source 1:1",
  ]);
  demo.dispose();
});

test("cancels pending navigation without discarding committed panes", async () => {
  const requests: string[] = [];
  let targetAborted = false;
  const client = createSefariaClient({
    cache: false,
    fetch: async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      const requestPath = path(request);
      requests.push(requestPath);
      if (requestPath === "/api/v3/texts/Micah 6:8") {
        return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
      }
      if (requestPath === "/api/links/Micah 6:8") {
        return Response.json(linksPayload("Micah 6:8", "Rashi on Micah 6:8:1"));
      }
      if (requestPath === "/api/v3/texts/Delayed source 1:1") {
        return await new Promise<Response>((_resolve, reject) => {
          request.signal.addEventListener(
            "abort",
            () => {
              targetAborted = true;
              reject(request.signal.reason);
            },
            { once: true },
          );
        });
      }
      throw new Error(`Unexpected request: ${requestPath}`);
    },
  });
  const demo = startReaderWorkspace(document, client);

  await demo.navigate("Micah 6:8", false);
  const committedPanes = demo.view.panes;
  const settledStatus = document.querySelector("#status")?.textContent;
  demo.cancelPending();
  expect(document.querySelector("#status")?.textContent).toBe(settledStatus);

  const pending = demo.navigate("Delayed source 1:1", false);
  await vi.waitFor(() =>
    expect(requests).toContain("/api/v3/texts/Delayed source 1:1"),
  );

  demo.cancelPending();
  await pending;

  expect(targetAborted).toBe(true);
  expect(demo.view.panes).toEqual(committedPanes);
  expect(document.querySelector("#status")?.textContent).toBe(
    "Reader loading was interrupted.",
  );
  demo.dispose();
});

test("selects an exact segment from a deployed-shape expanded section", async () => {
  const requests: string[] = [];
  const versions: string[] = [];
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(path(request));
        versions.push(...new URL(request.url).searchParams.getAll("version"));
        if (path(request) === "/api/v3/texts/Micah 6:8") {
          return Response.json(expandedSectionPayload());
        }
        if (path(request) === "/api/links/Micah 6:8") {
          return Response.json(linksPayload("Micah 6:8", "Other 1:1"));
        }
        throw new Error(`Unexpected request: ${path(request)}`);
      },
    }),
  );

  await demo.navigate("Micah 6:8", false);

  expect(
    document.querySelector<SefariaSourceCard>("sefaria-source-card")
      ?.selectedPosition,
  ).toEqual([7]);
  expect(requests).toEqual(["/api/v3/texts/Micah 6:8", "/api/links/Micah 6:8"]);
  expect(versions).toEqual(["primary", "translation"]);
  demo.dispose();
});

test("commits a qualified contextual source with its effective request", async () => {
  const requests: string[] = [];
  const responses = new Map<string, unknown>([
    ["/api/v3/texts/Micah 6:8", sourcePayload("Micah 6:8", "Micah 6:8")],
    ["/api/links/Micah 6:8", linksPayload("Micah 6:8", "Genesis 1:2")],
    ["/api/v3/texts/Genesis 1:2", parsedContextualTarget],
    ["/api/v3/texts/Genesis 1", parsedContextualSection],
    ["/api/links/Genesis 1:2", parsedContextualLinks],
  ]);
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(path(request));
        const payload = responses.get(path(request));
        if (payload === undefined) {
          throw new Error(`Unexpected request: ${path(request)}`);
        }
        return Response.json(payload);
      },
    }),
  );
  await demo.navigate("Micah 6:8", false);

  document
    .querySelector<SefariaConnectionsPanel>("sefaria-connections-panel")!
    .dispatchEvent(
      new CustomEvent("sefaria-connection-select", {
        detail: { targetRef: "Genesis 1:2" },
      }),
    );
  await vi.waitFor(() => expect(demo.view.panes).toHaveLength(3));

  expect(requests).toEqual([
    "/api/v3/texts/Micah 6:8",
    "/api/links/Micah 6:8",
    "/api/v3/texts/Genesis 1:2",
    "/api/v3/texts/Genesis 1",
    "/api/links/Genesis 1:2",
  ]);
  expect(
    document.querySelectorAll<SefariaSourceCard>("sefaria-source-card")[1]
      ?.selectedPosition,
  ).toEqual([1]);
  demo.dispose();
});

test("drives the supported reader component through navigation and Back", async () => {
  const requests: string[] = [];
  const responses = new Map<string, unknown>([
    ["/api/v3/texts/Micah 6:8", sourcePayload("Micah 6:8", "Micah 6:8")],
    ["/api/links/Micah 6:8", linksPayload("Micah 6:8", "Rashi on Micah 6:8:1")],
    [
      "/api/v3/texts/Rashi on Micah 6:8:1",
      sourcePayload("Rashi on Micah 6:8:1", "Rashi on Micah 6:8:1"),
    ],
    [
      "/api/links/Rashi on Micah 6:8:1",
      linksPayload("Rashi on Micah 6:8:1", "Other 1:1"),
    ],
  ]);
  const demo = startControlledReader(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(path(request));
        const payload = responses.get(path(request));
        if (payload === undefined) {
          throw new Error(`Unexpected request: ${path(request)}`);
        }
        return Response.json(payload);
      },
    }),
  );
  await demo.navigate("Micah 6:8");
  let reader = document.querySelector<SefariaReader>("sefaria-reader")!;
  await reader.updateComplete;

  expect(document.querySelectorAll("sefaria-reader")).toHaveLength(1);
  expect(document.querySelectorAll(".reader-pane")).toHaveLength(0);
  expect(reader.canGoBack).toBe(false);
  const bookmark = reader.querySelector<HTMLButtonElement>(
    '[slot="toolbar-actions"]',
  )!;
  expect(bookmark.textContent).toBe("Bookmark Micah 6:8");
  expect(bookmark.disabled).toBe(false);
  const requestsBeforeBookmark = requests.length;
  bookmark.click();
  expect(document.querySelector("#bookmark-status")?.textContent).toBe(
    "Bookmarked Micah 6:8 in this page.",
  );
  expect(requests).toHaveLength(requestsBeforeBookmark);
  reader.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: {
        originEntryId: "entry-1",
        targetRef: "Rashi on Micah 6:8:1",
      },
    }),
  );
  await vi.waitFor(() =>
    expect(
      document.querySelector<SefariaReader>("sefaria-reader")?.currentEntryId,
    ).toBe("entry-2"),
  );
  reader = document.querySelector<SefariaReader>("sefaria-reader")!;
  await reader.updateComplete;

  expect(reader.canGoBack).toBe(true);
  reader.shadowRoot
    ?.querySelector<HTMLButtonElement>('[data-action="back"]')
    ?.click();
  await vi.waitFor(() => expect(reader.currentEntryId).toBe("entry-1"));

  expect(reader.canGoBack).toBe(false);
  expect(requests).toEqual([
    "/api/v3/texts/Micah 6:8",
    "/api/links/Micah 6:8",
    "/api/v3/texts/Rashi on Micah 6:8:1",
    "/api/links/Rashi on Micah 6:8:1",
  ]);
  demo.dispose();
});

test("shows full initial loading before one persistent controlled Reader commits", async () => {
  let resolveSource!: (response: Response) => void;
  const pendingSource = new Promise<Response>((resolve) => {
    resolveSource = resolve;
  });
  const demo = startControlledReader(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        if (path(request) === "/api/v3/texts/Micah 6:8") {
          return pendingSource;
        }
        if (path(request) === "/api/links/Micah 6:8") {
          return Response.json([]);
        }
        throw new Error(`Unexpected request: ${path(request)}`);
      },
    }),
  );

  const navigation = demo.navigate("Micah 6:8");
  const reader = document.querySelector<SefariaReader>("sefaria-reader")!;
  await vi.waitFor(() =>
    expect(reader.shadowRoot?.textContent).toContain("Opening Reader"),
  );

  expect(reader.currentEntryId).toBeUndefined();
  const bookmark = reader.querySelector<HTMLButtonElement>(
    '[slot="toolbar-actions"]',
  )!;
  expect(bookmark.disabled).toBe(true);
  expect(bookmark.assignedSlot).toBeNull();
  expect(
    reader.shadowRoot
      ?.querySelector(".initial-loading")
      ?.getAttribute("aria-busy"),
  ).toBe("true");
  expect(reader.shadowRoot?.textContent).toContain("Opening Reader");

  resolveSource(Response.json(sourcePayload("Micah 6:8", "Micah 6:8")));
  await navigation;
  await reader.updateComplete;

  expect(reader.status).toBe("ready");
  expect(reader.selectedRef).toBe("Micah 6:8");
  expect(bookmark.disabled).toBe(false);
  expect(bookmark.assignedSlot?.name).toBe("toolbar-actions");
  demo.dispose();
});

test("clears full loading when an initial load is aborted and its replacement fails", async () => {
  const demo = startControlledReader(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        if (path(request) === "/api/v3/texts/Micah 6:7") {
          return await new Promise<Response>((_resolve, reject) => {
            request.signal.addEventListener(
              "abort",
              () => reject(request.signal.reason),
              { once: true },
            );
          });
        }
        if (path(request) === "/api/v3/texts/Micah 6:8") {
          throw new TypeError("Initial source unavailable.");
        }
        throw new Error(`Unexpected request: ${path(request)}`);
      },
    }),
  );

  const aborted = demo.navigate("Micah 6:7");
  const reader = document.querySelector<SefariaReader>("sefaria-reader")!;
  await vi.waitFor(() =>
    expect(reader.shadowRoot?.textContent).toContain("Opening Reader"),
  );
  await demo.navigate("Micah 6:8");
  await aborted;
  await reader.updateComplete;

  expect(reader.status).toBe("error");
  expect(reader.currentEntryId).toBeUndefined();
  expect(reader.shadowRoot?.textContent).not.toContain("Opening Reader");
  expect(document.querySelector("#status")?.textContent).toBe(
    "Micah 6:8 could not be opened.",
  );
  expect(
    reader.shadowRoot?.querySelector('[role="alert"]')?.textContent,
  ).toContain("This content couldn't be loaded.");
  demo.dispose();
});

test("the controlled Reader ignores a blank reference", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>();
  const demo = startControlledReader(
    document,
    createSefariaClient({ cache: false, fetch }),
  );
  try {
    const before = document.querySelector("#status")?.textContent;
    await demo.navigate("   ");
    expect(document.querySelector("#status")?.textContent).toBe(before);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    demo.dispose();
  }
});

test("the controlled Reader completes an empty passage without enabling bookmarking", async () => {
  const body = sourcePayload("Micah 6:8", "Micah 6:8");
  body.versions = [];
  body.available_versions = [];
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(body));
  const demo = startControlledReader(
    document,
    createSefariaClient({ cache: false, fetch }),
  );
  try {
    const navigation = demo.navigate("Micah 6:8");
    await vi.waitFor(() =>
      expect(document.querySelector("#status")?.textContent).toBe(
        "No text to show for Micah 6:8.",
      ),
    );
    await navigation;
    const reader = document.querySelector<SefariaReader>("sefaria-reader")!;
    expect(reader.status).toBe("empty");
    expect(
      reader.querySelector<HTMLButtonElement>('[slot="toolbar-actions"]')
        ?.disabled,
    ).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  } finally {
    demo.dispose();
  }
});

test("the controlled Reader settles after opening an empty passage and going back", async () => {
  const empty = sourcePayload("Micah 7", "Micah 7");
  empty.versions = [];
  empty.available_versions = [];
  const demo = startControlledReader(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        if (path(request).startsWith("/api/links/")) return Response.json([]);
        return Response.json(
          path(request) === "/api/v3/texts/Micah 7"
            ? empty
            : sourcePayload("Micah 6:8", "Micah 6:8"),
        );
      },
    }),
  );
  try {
    await demo.navigate("Micah 6:8");
    const reader = document.querySelector<SefariaReader>("sefaria-reader")!;
    reader.dispatchEvent(
      new CustomEvent("sefaria-reader-connection-select", {
        detail: { originEntryId: reader.currentEntryId, targetRef: "Micah 7" },
      }),
    );
    await vi.waitFor(() =>
      expect(document.querySelector("#status")?.textContent).toBe(
        "No text to show for Micah 7.",
      ),
    );
    expect(
      reader.querySelector<HTMLButtonElement>('[slot="toolbar-actions"]')
        ?.disabled,
    ).toBe(true);
    reader.shadowRoot!.querySelector<HTMLButtonElement>(".back")!.click();
    await vi.waitFor(() =>
      expect(document.querySelector("#status")?.textContent).toBe(
        "Showing Micah 6:8.",
      ),
    );
    expect(
      reader.querySelector<HTMLButtonElement>('[slot="toolbar-actions"]')
        ?.disabled,
    ).toBe(false);
  } finally {
    demo.dispose();
  }
});

test.each(["text", "links"])(
  "the controlled Reader keeps HTTP 400 %s diagnostics out of visitor copy",
  async (phase) => {
    const privateMessage = "Internal parameter diagnostic.";
    const demo = startControlledReader(
      document,
      createSefariaClient({
        cache: false,
        fetch: async (input) => {
          const request = input instanceof Request ? input : new Request(input);
          if (phase === "links" && path(request) === "/api/v3/texts/Micah 6:8")
            return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
          return Response.json(
            { error: privateMessage, ref: "Micah 6:8" },
            { status: 400 },
          );
        },
      }),
    );
    try {
      await demo.navigate("Micah 6:8");
      const reader = document.querySelector<SefariaReader>("sefaria-reader")!;
      await vi.waitFor(() => {
        expect(reader.status).toBe("error");
        expect(
          reader.shadowRoot?.querySelector('[role="alert"]')?.textContent,
        ).toContain("This content couldn't be loaded (HTTP 400).");
      });
      expect(document.body.textContent).not.toContain(privateMessage);
    } finally {
      demo.dispose();
    }
  },
);

test("replaces an external root on one persistent controlled Reader", async () => {
  const requests: string[] = [];
  let rejectPending!: (reason: unknown) => void;
  const pending = new Promise<Response>((_resolve, reject) => {
    rejectPending = reject;
  });
  let resolveLate!: (response: Response) => void;
  const late = new Promise<Response>((resolve) => {
    resolveLate = resolve;
  });
  const responses = new Map<string, unknown>([
    ["/api/v3/texts/Micah 6:8", sourcePayload("Micah 6:8", "Micah 6:8")],
    ["/api/links/Micah 6:8", linksPayload("Micah 6:8", "Rashi on Micah 6:8:1")],
    ["/api/v3/texts/Micah 6:7", sourcePayload("Micah 6:7", "Micah 6:7")],
    ["/api/links/Micah 6:7", linksPayload("Micah 6:7", "Other 1:1")],
  ]);
  const demo = startControlledReader(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        const requestPath = path(request);
        requests.push(requestPath);
        if (requestPath === "/api/v3/texts/Rashi on Micah 6:8:1") {
          return pending;
        }
        if (requestPath === "/api/v3/texts/Micah 6:6") {
          return late;
        }
        const payload = responses.get(requestPath);
        if (payload === undefined) {
          throw new Error(`Unexpected request: ${requestPath}`);
        }
        return Response.json(payload);
      },
    }),
  );
  await demo.navigate("Micah 6:8");
  const reader = document.querySelector<SefariaReader>("sefaria-reader")!;
  await reader.updateComplete;

  const failed = demo.navigate("Rashi on Micah 6:8:1");
  await vi.waitFor(() =>
    expect(document.querySelector("#status")?.textContent).toContain(
      "Opening Rashi on Micah 6:8:1",
    ),
  );
  await vi.waitFor(() =>
    expect(reader.shadowRoot?.textContent).toContain(
      "Opening a new Reader location",
    ),
  );
  expect(reader.currentEntryId).toBe("entry-1");
  expect(reader.selectedRef).toBe("Micah 6:8");
  const bookmark = reader.querySelector<HTMLButtonElement>(
    '[slot="toolbar-actions"]',
  )!;
  expect(bookmark.disabled).toBe(true);
  bookmark.click();
  expect(document.querySelector("#bookmark-status")?.textContent).toBe("");
  expect(reader.shadowRoot?.textContent).toContain(
    "Opening a new Reader location",
  );
  rejectPending(new TypeError("Source unavailable."));
  await failed;
  await reader.updateComplete;
  expect(reader.status).toBe("error");
  expect(bookmark.disabled).toBe(true);
  expect(reader.shadowRoot?.querySelector("sefaria-source-card")).toBeNull();
  expect(document.querySelector("#status")?.textContent).toBe(
    "Rashi on Micah 6:8:1 could not be opened.",
  );
  expect(
    reader.shadowRoot?.querySelector('[role="alert"]')?.textContent,
  ).toContain("This content couldn't be loaded.");
  expect(document.querySelector<HTMLInputElement>('[name="tref"]')?.value).toBe(
    "Micah 6:8",
  );

  const vocalization =
    document.querySelector<HTMLSelectElement>("#vocalization-mode")!;
  vocalization.value = "nikkud";
  await demo.navigate("Micah 6:7");
  await reader.updateComplete;

  expect(document.querySelectorAll("sefaria-reader")).toHaveLength(1);
  expect(document.querySelector("sefaria-reader")).toBe(reader);
  expect(reader.currentEntryId).toBe("entry-2");
  expect(reader.canGoBack).toBe(false);
  expect(reader.selectedRef).toBe("Micah 6:7");
  expect(bookmark.textContent).toBe("Bookmark Micah 6:7");
  bookmark.click();
  expect(document.querySelector("#bookmark-status")?.textContent).toBe(
    "Bookmarked Micah 6:7 in this page.",
  );
  expect(reader.vocalizationMode).toBe("nikkud");
  await vi.waitFor(() =>
    expect(reader.shadowRoot?.activeElement).toBe(
      reader.shadowRoot?.querySelector('[data-current-heading="true"]'),
    ),
  );

  const superseded = demo.navigate("Micah 6:6");
  await vi.waitFor(() =>
    expect(document.querySelector("#status")?.textContent).toContain(
      "Opening Micah 6:6",
    ),
  );
  expect(reader.status).toBe("loading");
  const latest = demo.navigate("Micah 6:8");
  await vi.waitFor(() =>
    expect(document.querySelector("#status")?.textContent).toContain(
      "Opening Micah 6:8",
    ),
  );
  expect(document.querySelector("#status")?.textContent).not.toContain(
    "Micah 6:6",
  );
  await latest;
  resolveLate(Response.json(sourcePayload("Micah 6:6", "Micah 6:6")));
  await superseded;

  expect(reader.currentEntryId).toBe("entry-3");
  expect(reader.selectedRef).toBe("Micah 6:8");
  expect(document.querySelector<HTMLInputElement>('[name="tref"]')?.value).toBe(
    "Micah 6:8",
  );
  expect(requests).toEqual([
    "/api/v3/texts/Micah 6:8",
    "/api/links/Micah 6:8",
    "/api/v3/texts/Rashi on Micah 6:8:1",
    "/api/v3/texts/Micah 6:7",
    "/api/links/Micah 6:7",
    "/api/v3/texts/Micah 6:6",
    "/api/v3/texts/Micah 6:8",
    "/api/links/Micah 6:8",
  ]);
  demo.dispose();
});

test("source reselection prunes descendants and performs one links request", async () => {
  const requests: string[] = [];
  const responses = new Map<string, unknown>([
    ["/api/v3/texts/Micah 6:8", sourcePayload("Micah 6:8", "Micah 6:8")],
    ["/api/links/Micah 6:8", linksPayload("Micah 6:8", "Rashi on Micah 6:8:1")],
    [
      "/api/v3/texts/Rashi on Micah 6:8:1",
      sourcePayload("Rashi on Micah 6:8:1", "Rashi on Micah 6:8:1"),
    ],
    [
      "/api/links/Rashi on Micah 6:8:1",
      linksPayload("Rashi on Micah 6:8:1", "Other 1:1"),
    ],
  ]);
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(path(request));
        const payload = responses.get(path(request));
        if (payload === undefined) {
          throw new Error(`Unexpected request: ${path(request)}`);
        }
        return Response.json(payload);
      },
    }),
  );
  await demo.navigate("Micah 6:8", false);
  document
    .querySelector<SefariaConnectionsPanel>("sefaria-connections-panel")!
    .dispatchEvent(
      new CustomEvent("sefaria-connection-select", {
        detail: {
          id: "link-Micah 6:8",
          targetRef: "Rashi on Micah 6:8:1",
        },
      }),
    );
  await vi.waitFor(() => expect(demo.view.panes).toHaveLength(3));
  requests.length = 0;
  const rootSource = document.querySelectorAll<SefariaSourceCard>(
    "sefaria-source-card",
  )[0]!;
  rootSource.dispatchEvent(
    new CustomEvent("sefaria-source-select", {
      detail: { position: [], ref: "Micah 6:8" },
    }),
  );
  await vi.waitFor(() => expect(demo.view.panes).toHaveLength(2));

  expect(demo.view.panes.every((pane) => pane.entryId === "entry-1")).toBe(
    true,
  );
  expect(requests).toEqual(["/api/links/Micah 6:8"]);
  demo.dispose();
});

test("category and page changes reproject a captured response without I/O", async () => {
  const requests: string[] = [];
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(path(request));
        if (path(request) === "/api/v3/texts/Micah 6:8") {
          return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
        }
        if (path(request) === "/api/links/Micah 6:8") {
          return Response.json(pagedLinksPayload("Micah 6:8", 12));
        }
        throw new Error(`Unexpected request: ${path(request)}`);
      },
    }),
  );
  await demo.navigate("Micah 6:8", false);
  const requestCount = requests.length;
  let panel = document.querySelector<SefariaConnectionsPanel>(
    "sefaria-connections-panel",
  )!;

  panel.dispatchEvent(
    new CustomEvent("sefaria-connections-category-change", {
      detail: { category: "Commentary" },
    }),
  );
  panel = document.querySelector<SefariaConnectionsPanel>(
    "sefaria-connections-panel",
  )!;
  panel.dispatchEvent(
    new CustomEvent("sefaria-connections-page-change", {
      detail: { page: 2 },
    }),
  );

  expect(requests).toHaveLength(requestCount);
  panel = document.querySelector<SefariaConnectionsPanel>(
    "sefaria-connections-panel",
  )!;
  expect(panel.source).toBeDefined();
  expect(panel.category).toBe("Commentary");
  expect(panel.page).toBe(2);
  demo.dispose();
});

test("a links failure preserves committed text and renders an explicit outcome", async () => {
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        if (path(request) === "/api/v3/texts/Micah 6:8") {
          return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
        }
        throw new TypeError("Connections transport failed.");
      },
    }),
  );

  await demo.navigate("Micah 6:8", false);

  expect(document.querySelector("sefaria-source-card")).not.toBeNull();
  expect(
    document.querySelector<HTMLElement>(".reader-pane [role='alert']")
      ?.textContent,
  ).toContain("Connections transport failed.");
  expect(
    document.querySelector<HTMLElement>("#host-error")?.textContent,
  ).toContain("Connections transport failed.");
  demo.dispose();
});

test("rejects another visible pane with an instruction before requesting it", async () => {
  const requests: string[] = [];
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(path(request));
        if (path(request) === "/api/v3/texts/Micah 6:8") {
          return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
        }
        if (path(request) === "/api/links/Micah 6:8") {
          return Response.json(
            linksPayload("Micah 6:8", "Rashi on Micah 6:8:1"),
          );
        }
        throw new Error(`Unexpected request: ${path(request)}`);
      },
    }),
    { maxPanes: 2 },
  );
  await demo.navigate("Micah 6:8", false);
  document
    .querySelector<SefariaConnectionsPanel>("sefaria-connections-panel")!
    .dispatchEvent(
      new CustomEvent("sefaria-connection-select", {
        detail: { targetRef: "Rashi on Micah 6:8:1" },
      }),
    );
  await vi.waitFor(() =>
    expect(
      document.querySelector<HTMLElement>("#host-error")?.textContent,
    ).toContain("Close a pane before opening another"),
  );

  expect(requests).toEqual(["/api/v3/texts/Micah 6:8", "/api/links/Micah 6:8"]);
  expect(demo.view.panes).toHaveLength(2);
  demo.dispose();
});

test("a removed-path action makes a delayed completion ineligible", async () => {
  let finishChild!: (response: Response) => void;
  const client = createSefariaClient({
    cache: false,
    fetch: async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      switch (path(request)) {
        case "/api/v3/texts/Micah 6:8":
          return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
        case "/api/links/Micah 6:8":
          return Response.json(
            linksPayload("Micah 6:8", "Rashi on Micah 6:8:1"),
          );
        case "/api/v3/texts/Rashi on Micah 6:8:1":
          return await new Promise<Response>((resolve) => {
            finishChild = resolve;
          });
        default:
          throw new Error(`Unexpected request: ${path(request)}`);
      }
    },
  });
  const demo = startReaderWorkspace(document, client);
  await demo.navigate("Micah 6:8", false);
  const rootPaneId = demo.view.panes[0]!.id;
  document
    .querySelector<SefariaConnectionsPanel>("sefaria-connections-panel")!
    .dispatchEvent(
      new CustomEvent("sefaria-connection-select", {
        detail: {
          id: "link-Micah 6:8",
          targetRef: "Rashi on Micah 6:8:1",
        },
      }),
    );
  await vi.waitFor(() => expect(finishChild).toBeTypeOf("function"));

  demo.activatePane(rootPaneId);
  finishChild(
    Response.json(
      sourcePayload("Rashi on Micah 6:8:1", "Rashi on Micah 6:8:1"),
    ),
  );
  await Promise.resolve();

  expect(demo.view.panes).toHaveLength(2);
  expect(demo.view.panes.every((pane) => pane.entryId === "entry-1")).toBe(
    true,
  );
  demo.dispose();
});

test("uses a viewport-bound horizontal workspace with independently scrolling panes", async () => {
  const workspace = document.querySelector<HTMLElement>("#workspace")!;
  const site = document.querySelector<HTMLElement>("#reader-site")!;
  const client = createSefariaClient({
    cache: false,
    fetch: async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      if (path(request) === "/api/v3/texts/Micah 6:8") {
        return Response.json(sourcePayload("Micah 6:8", "Micah 6:8"));
      }
      if (path(request) === "/api/links/Micah 6:8") {
        return Response.json(linksPayload("Micah 6:8", "Other 1:1"));
      }
      throw new Error(`Unexpected request: ${path(request)}`);
    },
  });
  const demo = startReaderWorkspace(document, client);
  await demo.navigate("Micah 6:8", false);
  site.style.width = "1000px";
  await new Promise(requestAnimationFrame);
  const panes = [...document.querySelectorAll<HTMLElement>(".reader-pane")];

  expect(getComputedStyle(site).height).toBe(`${window.innerHeight}px`);
  expect(workspace.dataset.paneCount).toBe("2");
  expect(getComputedStyle(panes[0]!).flexBasis).toBe("68%");
  expect(getComputedStyle(panes[1]!).flexBasis).toBe("32%");
  expect(getComputedStyle(workspace).overflowX).toBe("auto");
  expect(
    panes.every((pane) => getComputedStyle(pane).overflowY === "auto"),
  ).toBe(true);

  site.style.width = "360px";
  await new Promise(requestAnimationFrame);
  const activePaneId = demo.view.panes.at(-1)!.id;
  expect(
    panes.filter((pane) => getComputedStyle(pane).display !== "none"),
  ).toHaveLength(1);
  expect(
    panes.find((pane) => pane.dataset.paneId === activePaneId)?.dataset.active,
  ).toBe("true");
  expect(getComputedStyle(panes[1]!).flexBasis).toBe("100%");
  expect(panes[1]!.getBoundingClientRect().width).toBe(
    workspace.getBoundingClientRect().width,
  );
  document.querySelector<HTMLButtonElement>("#pane-path button")!.click();
  await new Promise(requestAnimationFrame);
  const activeSource = document.querySelector<HTMLElement>(
    '.reader-pane[data-pane-kind="source"]',
  )!;
  expect(activeSource.dataset.active).toBe("true");
  expect(activeSource.getBoundingClientRect().width).toBe(
    workspace.getBoundingClientRect().width,
  );
  demo.dispose();
});

test("closing a child source prunes it and its connections", async () => {
  const responses = new Map<string, unknown>([
    ["/api/v3/texts/Micah 6:8", sourcePayload("Micah 6:8", "Micah 6:8")],
    ["/api/links/Micah 6:8", linksPayload("Micah 6:8", "Rashi on Micah 6:8:1")],
    [
      "/api/v3/texts/Rashi on Micah 6:8:1",
      sourcePayload("Rashi on Micah 6:8:1", "Rashi on Micah 6:8:1"),
    ],
    [
      "/api/links/Rashi on Micah 6:8:1",
      linksPayload("Rashi on Micah 6:8:1", "Other 1:1"),
    ],
  ]);
  const demo = startReaderWorkspace(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        const payload = responses.get(path(request));
        if (payload === undefined) {
          throw new Error(`Unexpected request: ${path(request)}`);
        }
        return Response.json(payload);
      },
    }),
  );
  await demo.navigate("Micah 6:8", false);
  document
    .querySelector<SefariaConnectionsPanel>("sefaria-connections-panel")!
    .dispatchEvent(
      new CustomEvent("sefaria-connection-select", {
        detail: {
          id: "link-Micah 6:8",
          targetRef: "Rashi on Micah 6:8:1",
        },
      }),
    );
  await vi.waitFor(() => expect(demo.view.panes).toHaveLength(3));

  demo.closePane(demo.view.panes[1]!.id);

  expect(demo.view.panes).toHaveLength(1);
  expect(demo.view.currentEntryId).toBe("entry-1");
  demo.dispose();
});
