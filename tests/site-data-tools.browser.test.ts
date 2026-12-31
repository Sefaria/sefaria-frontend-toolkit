import { expect, test, vi } from "vitest";

import type { SefariaReader, SefariaSourceCard } from "@sefaria/web-components";

import micah from "./site-fixtures/micah-6-8-2026-09-28.json";
import micahChapter from "./site-fixtures/micah-6-2026-12-22.json";
import { createMcpReaderSource } from "../examples/mcp-app/src/app.js";

function stubFetch() {
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    requests.push(url);
    if (url.endsWith("/data/micah-6-8.json")) {
      return new Response(JSON.stringify(micah.payload), {
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/data/micah-6.json")) {
      return new Response(JSON.stringify(micahChapter.payload), {
        headers: { "content-type": "application/json" },
      });
    }
    if (url.includes("/api/links/")) {
      return new Response("[]", {
        headers: { "content-type": "application/json" },
      });
    }
    throw new TypeError(`Unexpected request: ${url}`);
  });
  return requests;
}

test("supplied Source Card data renders with zero Sefaria requests", async () => {
  const requests = stubFetch();
  document.body.innerHTML = "<sefaria-source-card></sefaria-source-card>";
  await import("../examples/site-snippets/supplied-source-card-data.ts");
  const card = document.querySelector(
    "sefaria-source-card",
  ) as SefariaSourceCard;
  await vi.waitFor(() => expect(card.status).toBe("ready"));
  expect(requests).toEqual(["/data/micah-6-8.json"]);
  vi.unstubAllGlobals();
});

function renderedText(node: Node): string {
  const children = [...node.childNodes];
  if (node instanceof Element && node.shadowRoot) {
    children.unshift(node.shadowRoot);
  }
  return node.nodeType === Node.TEXT_NODE
    ? (node.textContent ?? "")
    : children.map(renderedText).join("");
}

test("a Reader uses separate local verse and chapter responses without Sefaria requests", async () => {
  const requests = stubFetch();
  document.body.innerHTML = "<sefaria-reader></sefaria-reader>";
  await import("../examples/site-snippets/local-reader-loader.ts");
  const reader = document.querySelector("sefaria-reader") as SefariaReader;
  await vi.waitFor(() => expect(reader.status).toBe("ready"));
  expect(reader.selectedRef).toBe("Micah 6:8");
  // Micah 6:1 exists only in the chapter response, so its text proves Reader used it.
  await vi.waitFor(() =>
    expect(renderedText(reader)).toContain(
      "present [My] case before the mountains",
    ),
  );
  expect([...requests].sort()).toEqual([
    "/data/micah-6-8.json",
    "/data/micah-6.json",
  ]);
  vi.unstubAllGlobals();
});
test("the MCP App Reader continues through host tools, never Sefaria", async () => {
  const requests = stubFetch();
  const callServerTool = vi.fn(async () => ({
    content: [],
    isError: true,
  }));
  const source = createMcpReaderSource({ callServerTool });
  document.body.innerHTML = "<sefaria-reader></sefaria-reader>";
  const reader = document.querySelector("sefaria-reader") as SefariaReader;
  reader.source = source;
  reader.sref = "Micah 6:8";
  await vi.waitFor(() => expect(callServerTool).toHaveBeenCalledOnce());
  expect(callServerTool.mock.calls[0]?.[0]).toMatchObject({
    name: "get_text",
    arguments: { reference: "Micah 6:8" },
  });
  expect(requests).toEqual([]);
  vi.unstubAllGlobals();
});
