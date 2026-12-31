import { createSefariaClient } from "@sefaria/api-client";
import type {
  SefariaConnectionsPanel,
  SefariaSourceCard,
} from "@sefaria/web-components";
import { beforeEach, expect, test, vi } from "vitest";
import target from "../../../../packages/client/test/fixtures/v3-connections-genesis-target-2026-09-06.json";
import context from "../../../../packages/client/test/fixtures/v3-connections-genesis-section-2026-09-06.json";
import rashiTarget from "../../../../packages/client/test/fixtures/v3-connections-rashi-range-2026-09-06.json";
import rashiContext from "../../../../packages/client/test/fixtures/v3-connections-rashi-section-2026-09-06.json";
import capturedLinks from "../../../../packages/client/test/fixtures/links-connections-preview-2026-09-06.json";
import { startConnectionsDemo } from "./app.js";

beforeEach(() => {
  document.body.innerHTML = `<form id="reader-form"><input name="tref" value="Genesis 1:2"><button>Open</button></form>
    <input id="show-previews" type="checkbox" checked><input id="metadata-only" type="checkbox">
    <select id="content-language"><option>both</option><option>primary</option><option>translation</option></select><input id="show-address-labels" type="checkbox" checked><select id="layout"><option>auto</option></select><select id="side-order"><option>primary-first</option></select><select id="vocalization-mode"><option>taamim_and_nikkud</option><option>nikkud</option><option>none</option></select>
    <p id="status"></p><p id="host-error" hidden></p><p id="request-counts"></p>
    <sefaria-source-card id="reader"></sefaria-source-card><sefaria-connections-panel id="connections"></sefaria-connections-panel>`;
});

function reader(): SefariaSourceCard {
  return document.querySelector("sefaria-source-card")!;
}
function panel(): SefariaConnectionsPanel {
  return document.querySelector("sefaria-connections-panel")!;
}
function response(request: Request): Response {
  const path = decodeURIComponent(new URL(request.url).pathname);
  if (path.startsWith("/api/links/")) return Response.json(capturedLinks);
  const payload = new Map<string, unknown>([
    ["/api/v3/texts/Genesis 1:2", target],
    ["/api/v3/texts/Genesis 1", context],
    ["/api/v3/texts/Rashi on Genesis 1:1:1-2", rashiTarget],
    ["/api/v3/texts/Rashi on Genesis 1:1", rashiContext],
  ]).get(path);
  if (!payload) throw new Error(`Unexpected request: ${path}`);
  return Response.json(payload);
}

test("real factories open context, select one first target, and load its links", async () => {
  const requests: string[] = [];
  const client = createSefariaClient({
    fetch: async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      requests.push(decodeURIComponent(request.url));
      return response(request);
    },
  });
  const demo = startConnectionsDemo(document, client);
  await demo.navigate("Genesis 1:2");
  expect(reader().status).toBe("ready");
  expect(reader().sref).toBe("Genesis 1");
  expect(reader().selectedPosition).toEqual([1]);
  expect(requests).toHaveLength(3);
  expect(requests[2]).toContain("/api/links/Genesis 1:2");
  await demo.navigate("Rashi on Genesis 1:1:1-2");
  expect(reader().sref).toBe("Rashi on Genesis 1:1");
  expect(reader().selectedPosition).toEqual([0]);
  expect(requests.at(-1)).toContain("/api/links/Rashi on Genesis 1:1:1?");
  expect(requests).toHaveLength(6);
  demo.dispose();
});

test("initial navigation can preserve host focus", async () => {
  const input = document.querySelector<HTMLInputElement>('[name="tref"]')!;
  input.focus();
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({
      fetch: async (value) =>
        response(value instanceof Request ? value : new Request(value)),
    }),
  );
  await demo.navigate("Genesis 1:2", false);
  expect(document.activeElement).toBe(input);
  demo.dispose();
});

test("direct capture requests retain the connections factory query defaults", async () => {
  const requests: URL[] = [];
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({
      cache: false,
      fetch: async (input) => {
        const request = input instanceof Request ? input : new Request(input);
        requests.push(new URL(request.url));
        return response(request);
      },
    }),
  );

  await demo.navigate("Genesis 1:2");
  document.querySelector<HTMLInputElement>("#metadata-only")!.checked = true;
  await demo.navigate("Genesis 1:2");

  const links = requests.filter((url) =>
    url.pathname.startsWith("/api/links/"),
  );
  expect(
    links.map((url) => ({
      withText: url.searchParams.get("with_text"),
      withSheetLinks: url.searchParams.get("with_sheet_links"),
    })),
  ).toEqual([
    { withText: "1", withSheetLinks: "0" },
    { withText: "0", withSheetLinks: "0" },
  ]);
  demo.dispose();
});

test("local paging/category/preview display use only the current capture", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
    response(input instanceof Request ? input : new Request(input)),
  );
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  await demo.navigate("Genesis 1:2");
  panel().setAttribute("category", "Commentary");
  panel().setAttribute("page", "1");
  await panel().updateComplete;
  expect(panel().category).toBe("Commentary");
  expect(panel().page).toBe(1);
  document.querySelector<HTMLInputElement>("#show-previews")!.click();
  expect(panel().showPreviews).toBe(false);
  const showAddressLabels = document.querySelector<HTMLInputElement>(
    "#show-address-labels",
  )!;
  showAddressLabels.click();
  expect(reader().showAddressLabels).toBe(false);
  const vocalizationMode =
    document.querySelector<HTMLSelectElement>("#vocalization-mode")!;
  vocalizationMode.value = "none";
  vocalizationMode.dispatchEvent(new Event("change"));
  expect(reader().vocalizationMode).toBe("none");
  expect(panel().vocalizationMode).toBe("none");
  expect(fetch).toHaveBeenCalledTimes(3);
  demo.dispose();
});

test("loading previews preserves the active category and page", async () => {
  document.querySelector<HTMLInputElement>("#metadata-only")!.checked = true;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
    response(input instanceof Request ? input : new Request(input)),
  );
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  await demo.navigate("Genesis 1:2");
  panel().setAttribute("category", "Commentary");
  panel().setAttribute("page", "1");
  await panel().updateComplete;
  const previewButton = [
    ...panel().shadowRoot!.querySelectorAll("button"),
  ].find((button) => button.textContent?.trim() === "Load previews");
  previewButton?.click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  expect(panel().category).toBe("Commentary");
  expect(panel().page).toBe(1);
  expect(panel().withText).toBe(true);
  demo.dispose();
});

test("selecting a reader row issues only a links request", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
    response(input instanceof Request ? input : new Request(input)),
  );
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  await demo.navigate("Genesis 1:2");
  reader().dispatchEvent(
    new CustomEvent("sefaria-source-select", {
      detail: { position: [0], ref: "Genesis 1:1" },
    }),
  );
  await vi.waitFor(() => expect(panel().sref).toBe("Genesis 1:1"));
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(reader().selectedPosition).toEqual([0]);
  demo.dispose();
});

test("a failed row links request never shows the previous row's connections", async () => {
  let failLinks = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    if (
      failLinks &&
      decodeURIComponent(new URL(request.url).pathname).startsWith(
        "/api/links/",
      )
    ) {
      throw new Error("links unavailable");
    }
    return response(request);
  });
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  await demo.navigate("Genesis 1:2");
  failLinks = true;
  reader().dispatchEvent(
    new CustomEvent("sefaria-source-select", {
      detail: { position: [0], ref: "Genesis 1:1" },
    }),
  );
  await vi.waitFor(() =>
    expect(document.querySelector("#status")!.textContent).toBe(
      "Connections for Genesis 1:1 could not be loaded.",
    ),
  );
  expect(reader().selectedPosition).toEqual([0]);
  expect(panel().status).toBe("error");
  expect(panel().sref).toBe("Genesis 1:1");
  expect(panel().shadowRoot!.querySelector("h2")).toBeNull();
  expect(panel().shadowRoot!.querySelector('[role="alert"]')?.textContent).toBe(
    "This content couldn't be loaded.",
  );
  expect(document.body.innerText).not.toContain("links unavailable");
  demo.dispose();
});

test("reloading the same row keeps its connections beside the alert when it fails", async () => {
  let failLinks = false;
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    return failLinks && new URL(request.url).pathname.startsWith("/api/links/")
      ? Response.json(
          { error: "Private.", ref: "Genesis 1:2" },
          { status: 400 },
        )
      : response(request);
  });
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({ cache: false, fetch }),
  );
  await demo.navigate("Genesis 1:2");
  failLinks = true;
  reader().dispatchEvent(
    new CustomEvent("sefaria-source-select", {
      detail: { position: [1], ref: "Genesis 1:2" },
    }),
  );
  await vi.waitFor(() => expect(panel().status).toBe("error"));
  await panel().updateComplete;
  expect(panel().shadowRoot!.querySelector("h2")?.textContent).toContain(
    "Genesis 1:2",
  );
  expect(panel().shadowRoot!.querySelector('[role="alert"]')?.textContent).toBe(
    "This content couldn't be loaded (HTTP 400).",
  );
  expect(document.body.innerText).not.toContain("Private.");
  demo.dispose();
});

test("an abandoned navigation leaves the newer row's connections alone", async () => {
  let failContext!: (reason: unknown) => void;
  const fetch: typeof globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path === "/api/v3/texts/Genesis 1:2") return Response.json(target);
    if (path === "/api/v3/texts/Genesis 1")
      return await new Promise<Response>((_resolve, reject) => {
        failContext = reject;
      });
    return Response.json(capturedLinks);
  };
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({ cache: false, fetch }),
  );
  const navigation = demo.navigate("Genesis 1:2");
  await vi.waitFor(() => expect(failContext).toBeTypeOf("function"));
  reader().dispatchEvent(
    new CustomEvent("sefaria-source-select", {
      detail: { position: [0], ref: "Genesis 1:1" },
    }),
  );
  failContext(new Error("Context unavailable."));
  await navigation;
  await vi.waitFor(() =>
    expect(document.querySelector("#status")!.textContent).toBe(
      "Selected Genesis 1:1.",
    ),
  );
  expect(panel().sref).toBe("Genesis 1:1");
  expect(panel().status).toBe("ready");
  demo.dispose();
});

test("a navigation replaced by a missing passage never delivers its links", async () => {
  let finishLinks: ((value: Response) => void) | undefined;
  let hold = false;
  const fetch: typeof globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path === "/api/v3/texts/Genesis 99")
      return Response.json({ error: "No such chapter." }, { status: 404 });
    if (hold && path === "/api/v3/texts/Genesis 1")
      return await new Promise<Response>(() => {});
    if (hold && path.startsWith("/api/links/"))
      return await new Promise<Response>((resolve) => {
        finishLinks = resolve;
      });
    return response(request);
  };
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({ cache: false, fetch }),
  );
  await demo.navigate("Genesis 1:2");
  hold = true;
  const abandoned = demo.navigate("Genesis 1:2");
  await vi.waitFor(() => expect(finishLinks).toBeTypeOf("function"));
  await demo.navigate("Genesis 99");
  await abandoned;
  finishLinks!(Response.json(capturedLinks));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(panel().status).toBe("empty");
  expect(document.querySelector("#status")!.textContent).toBe(
    "Genesis 99 could not be opened.",
  );
  demo.dispose();
});

test("a passage with no text ends the loading state", async () => {
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({
      cache: false,
      fetch: async () =>
        Response.json({ ...target, versions: [], available_versions: [] }),
    }),
  );
  await demo.navigate("Genesis 1:2");
  expect(document.querySelector("#status")!.textContent).toBe(
    "Genesis 1:2 could not be opened.",
  );
  expect(document.querySelector("#host-error")!.textContent).toBe(
    "No text to show for Genesis 1:2.",
  );
  demo.dispose();
});

test("a missing passage shows Sefaria's message", async () => {
  const demo = startConnectionsDemo(
    document,
    createSefariaClient({
      cache: false,
      fetch: async () =>
        Response.json({ error: "No such chapter." }, { status: 404 }),
    }),
  );
  await demo.navigate("Genesis 99");
  expect(document.querySelector("#host-error")!.textContent).toBe(
    "No such chapter.",
  );
  demo.dispose();
});

test("context and links load concurrently and the reader commits first", async () => {
  let finishContext!: (value: Response) => void;
  let finishLinks!: (value: Response) => void;
  const requests: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    const path = decodeURIComponent(new URL(request.url).pathname);
    requests.push(path);
    if (path === "/api/v3/texts/Genesis 1:2") {
      return Response.json(target);
    }
    if (path === "/api/v3/texts/Genesis 1") {
      return await new Promise<Response>((resolve) => {
        finishContext = resolve;
      });
    }
    if (path === "/api/links/Genesis 1:2") {
      return await new Promise<Response>((resolve) => {
        finishLinks = resolve;
      });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  const navigation = demo.navigate("Genesis 1:2");
  await vi.waitFor(() => {
    expect(finishContext).toBeTypeOf("function");
    expect(finishLinks).toBeTypeOf("function");
  });
  expect(requests).toEqual([
    "/api/v3/texts/Genesis 1:2",
    "/api/v3/texts/Genesis 1",
    "/api/links/Genesis 1:2",
  ]);

  finishContext(Response.json(context));
  await vi.waitFor(() => expect(reader().status).toBe("ready"));
  expect(reader().sref).toBe("Genesis 1");
  expect(reader().selectedPosition).toEqual([1]);
  expect(panel().status).toBe("loading");

  finishLinks(Response.json(capturedLinks));
  await navigation;
  expect(panel().status).toBe("ready");
  expect(panel().sref).toBe("Genesis 1:2");
  demo.dispose();
});

test("a spanning target opens its first server-provided context", async () => {
  const spanning = structuredClone(target);
  Object.assign(spanning, {
    ref: "Genesis 1:1-50:26",
    sectionRef: "Genesis 1-50",
    sections: ["1", "1"],
    toSections: ["50", "26"],
    isSpanning: true,
    spanningRefs: ["Genesis 1:1-31", "Genesis 2:1-25"],
  });
  const requests: string[] = [];
  const fetch: typeof globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    const path = decodeURIComponent(new URL(request.url).pathname);
    requests.push(path);
    if (path === "/api/v3/texts/Genesis 1:1-50:26") {
      return Response.json(spanning);
    }
    if (path === "/api/v3/texts/Genesis 1:1-31") {
      return Response.json(context);
    }
    if (path === "/api/links/Genesis 1:1") {
      return Response.json(capturedLinks);
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  await demo.navigate("Genesis 1:1-50:26");
  expect(requests).toEqual([
    "/api/v3/texts/Genesis 1:1-50:26",
    "/api/v3/texts/Genesis 1:1-31",
    "/api/links/Genesis 1:1",
  ]);
  expect(reader().status).toBe("ready");
  expect(reader().sref).toBe("Genesis 1");
  expect(reader().selectedPosition).toEqual([0]);
  expect(panel().sref).toBe("Genesis 1:1");
  demo.dispose();
});

test("a missing contextual target aborts its sibling links request", async () => {
  const missingContext = structuredClone(context);
  for (const version of missingContext.versions) {
    if (Array.isArray(version.text)) {
      (version.text as (string | null)[])[1] = null;
    }
  }
  let linksAborted = false;
  const fetch: typeof globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    const path = decodeURIComponent(new URL(request.url).pathname);
    if (path === "/api/v3/texts/Genesis 1:2") {
      return Response.json(target);
    }
    if (path === "/api/v3/texts/Genesis 1") {
      return Response.json(missingContext);
    }
    if (path === "/api/links/Genesis 1:2") {
      return await new Promise<Response>((_resolve, reject) => {
        request.signal.addEventListener(
          "abort",
          () => {
            linksAborted = true;
            reject(request.signal.reason);
          },
          { once: true },
        );
      });
    }
    throw new Error(`Unexpected request: ${path}`);
  };
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  await demo.navigate("Genesis 1:2");
  expect(linksAborted).toBe(true);
  expect(reader().status).toBe("empty");
  expect(panel().status).toBe("empty");
  expect(
    document.querySelector<HTMLElement>("#host-error")!.textContent,
  ).toContain("not a selectable row");
  demo.dispose();
});

test("an obsolete target response cannot replace newer contextual navigation", async () => {
  let finish!: (value: Response) => void;
  let first = true;
  const fetch: typeof globalThis.fetch = async (input) => {
    const request = input instanceof Request ? input : new Request(input);
    if (first) {
      first = false;
      return await new Promise<Response>((resolve) => {
        finish = resolve;
      });
    }
    return response(request);
  };
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  const old = demo.navigate("Genesis 1:2");
  await vi.waitFor(() => expect(finish).toBeTypeOf("function"));
  await demo.navigate("Rashi on Genesis 1:1:1-2");
  finish(Response.json(target));
  await old;
  expect(reader().sref).toBe("Rashi on Genesis 1:1");
  expect(panel().sref).toBe("Rashi on Genesis 1:1:1");
  demo.dispose();
});

test("an obsolete reveal cannot replace newer links with a loading state", async () => {
  let finishReveal!: () => void;
  let revealCount = 0;
  vi.spyOn(reader(), "revealSelection").mockImplementation(async () => {
    revealCount += 1;
    if (revealCount === 1) {
      await new Promise<void>((resolve) => {
        finishReveal = resolve;
      });
    }
  });
  const fetch = vi.fn<typeof globalThis.fetch>(async (input) =>
    response(input instanceof Request ? input : new Request(input)),
  );
  const demo = startConnectionsDemo(document, createSefariaClient({ fetch }));
  const old = demo.navigate("Genesis 1:2");
  await vi.waitFor(() => expect(finishReveal).toBeTypeOf("function"));
  await demo.navigate("Rashi on Genesis 1:1:1-2");
  finishReveal();
  await old;
  expect(panel().status).toBe("ready");
  expect(panel().sref).toBe("Rashi on Genesis 1:1:1");
  demo.dispose();
});
