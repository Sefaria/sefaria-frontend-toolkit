import {
  createSefariaClient,
  zCoreV3TextsResponse,
  type CoreV3TextsResponse,
} from "@sefaria/api-client";
import { afterEach, expect, test, vi } from "vitest";

import { getPreparedState } from "./prepared-state.js";
import type { ReaderViewModel } from "./reader.js";
import micahFixture from "../../../examples/react-vite/src/micah-6-8.json";
import micahLinks from "../../../tests/site-fixtures/micah-6-8-links-2026-09-29.json";
import { CONNECTIONS_PAGE_SIZE } from "./connections-panel.js";
import type { SefariaDataSource } from "./data-source.js";
import { SefariaReader } from "./reader-element.js";
import { holdUpdates } from "../../../tests/hold-updates.js";

const micahTarget = zCoreV3TextsResponse.parse(
  micahFixture,
) as CoreV3TextsResponse;

function micahContext(): CoreV3TextsResponse {
  const payload = structuredClone(micahTarget);
  payload.ref = payload.sectionRef;
  payload.heRef = payload.heSectionRef;
  payload.sections = payload.sections.slice(0, -1);
  payload.toSections = payload.toSections.slice(0, -1);
  for (const version of payload.versions) {
    if (Array.isArray(version.text)) {
      throw new TypeError("Expected scalar Micah target text.");
    }
    const target = version.text;
    version.text = Array.from({ length: 8 }, (_, index) =>
      index === 7 ? target : `Synthetic Micah 6:${index + 1}.`,
    );
  }
  return zCoreV3TextsResponse.parse(payload) as CoreV3TextsResponse;
}

function micahVerse(verse: number): CoreV3TextsResponse {
  const payload = structuredClone(micahTarget);
  payload.ref = `Micah 6:${verse}`;
  payload.sections = ["6", String(verse)];
  payload.toSections = ["6", String(verse)];
  return zCoreV3TextsResponse.parse(payload) as CoreV3TextsResponse;
}

function micahSevenTarget(): CoreV3TextsResponse {
  const payload = structuredClone(micahTarget);
  payload.ref = "Micah 7:1";
  payload.heRef = "Micah 7:1";
  payload.sections = ["7", "1"];
  payload.toSections = ["7", "1"];
  payload.sectionRef = "Micah 7";
  payload.heSectionRef = "Micah 7";
  return zCoreV3TextsResponse.parse(payload) as CoreV3TextsResponse;
}

function micahSevenContext(): CoreV3TextsResponse {
  const payload = structuredClone(micahSevenTarget());
  payload.ref = payload.sectionRef;
  payload.heRef = payload.heSectionRef;
  payload.sections = ["7"];
  payload.toSections = ["7"];
  for (const version of payload.versions) {
    version.text = [version.text];
  }
  return zCoreV3TextsResponse.parse(payload) as CoreV3TextsResponse;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  document.body.replaceChildren();
});

function connectionsState(element: SefariaReader): string | undefined {
  const connections = getPreparedState<ReaderViewModel>(element)?.connections;
  return connections?.state === "component"
    ? connections.viewModel.state
    : connections?.state;
}

test("Reader does not expose public data", () => {
  const element = new SefariaReader();
  expect("data" in element).toBe(false);
});

test("a failed initial source does not load again on unchanged reconnect", async () => {
  const failure = new Error("Initial source unavailable.");
  const getText = vi.fn(async () => {
    throw failure;
  });
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getText } };
  document.body.append(element);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  element.remove();
  document.body.append(element);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(getText).toHaveBeenCalledTimes(1);
  expect(listener).toHaveBeenCalledTimes(1);
  expect(element.status).toBe("error");
});

test("Reader finishes loading when a superseding input is restored before reconciliation", async () => {
  let rejectInitial!: (reason: unknown) => void;
  const initial = new Promise<never>((_resolve, reject) => {
    rejectInitial = reject;
  });
  const getText = vi
    .fn(async (_request: { sref: string }, _signal?: AbortSignal) => ({
      status: 200,
      payload: micahContext(),
    }))
    .mockImplementationOnce(() => initial);
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks: async () => ({ status: 200, payload: [] }) },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(getText).toHaveBeenCalledTimes(1));

  const releaseUpdates = holdUpdates(element);
  element.sref = "Micah 7";
  rejectInitial(new Error("Abandoned request."));
  await new Promise((resolve) => setTimeout(resolve, 0));
  element.sref = "Micah 6";
  releaseUpdates();

  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(listener).not.toHaveBeenCalled();
  expect(getText.mock.calls).toEqual([
    [expect.objectContaining({ sref: "Micah 6" }), expect.any(AbortSignal)],
    [expect.objectContaining({ sref: "Micah 6" }), expect.any(AbortSignal)],
  ]);
});

test("a disabled starting source reports exactly one failure", async () => {
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = { kind: "disabled" };
  document.body.append(element);
  await element.updateComplete;
  expect(listener).toHaveBeenCalledTimes(1);
  expect(element.status).toBe("error");
});

test("a valid empty no-fallback Reader source commits without requesting links", async () => {
  const payload = micahContext();
  payload.versions = [];
  payload.available_versions = [];
  payload.warnings = [
    { french: { warning_code: 102, message: "No French edition." } },
  ];
  const getText = vi.fn(async () => ({ status: 200, payload }));
  const getLinks = vi.fn();
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6";
  element.translationLanguage = "french";
  element.translationFallback = "none";
  element.source = { kind: "custom", loader: { getText, getLinks } };
  document.body.append(element);
  await vi.waitFor(() => {
    expect(element.status).toBe("empty");
    const card = element.shadowRoot?.querySelector("sefaria-source-card");
    expect(card?.shadowRoot?.textContent).toContain("No french text.");
  });
  expect(listener).not.toHaveBeenCalled();
  expect(getText).toHaveBeenCalledTimes(1);
  expect(getLinks).not.toHaveBeenCalled();
});

test("an empty addressable verse does not expand into a nonempty chapter", async () => {
  const target = structuredClone(micahTarget);
  const chapter = micahContext();
  for (const version of target.versions) version.text = null;
  for (const version of chapter.versions) {
    if (Array.isArray(version.text)) version.text[7] = null;
  }
  const getText = vi.fn(async ({ sref }: { sref: string }) => ({
    status: 200,
    payload: sref === target.ref ? target : chapter,
  }));
  const getLinks = vi.fn();
  const listener = vi.fn<(event: Event) => void>();
  const element = new SefariaReader();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = target.ref;
  element.source = { kind: "custom", loader: { getText, getLinks } };
  document.body.append(element);

  await vi.waitFor(() => {
    expect(element.status).toBe("empty");
    expect(
      element.shadowRoot?.querySelector("sefaria-source-card"),
    ).not.toBeNull();
  });
  expect(listener).not.toHaveBeenCalled();
  expect(getText).toHaveBeenCalledTimes(1);
  expect(getLinks).not.toHaveBeenCalled();
});

test.each(["target", "context"] as const)(
  "a failed Reader %s qualification retains the response diagnostics",
  async (phase) => {
    const body = micahContext();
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
    if (phase === "context") {
      fetch.mockResolvedValueOnce(jsonResponse(micahTarget));
    }
    const element = new SefariaReader();
    const listener = vi.fn<(event: Event) => void>();
    element.addEventListener("sefaria-reader-error", listener);
    element.sref = phase === "target" ? "Micah 6" : "Micah 6:8";
    element.source = {
      kind: "client",
      client: createSefariaClient({ cache: false, fetch }),
    };
    document.body.append(element);
    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
      expect(element.status).toBe("error");
    });
    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      detail: {
        sref: element.sref,
        status: 200,
        body,
        keyStatus: "not_accepted",
      },
    });
    expect(fetch).toHaveBeenCalledTimes(phase === "target" ? 1 : 2);
  },
);

test("Reader reports conflicting link IDs after committing the source", async () => {
  const original = micahLinks.payload.find((link) => "_id" in link);
  if (original === undefined) throw new Error("Missing text-link fixture.");
  const body = [original, { ...original, category: "Conflicting category" }];
  const getLinks = vi.fn(async () => ({ status: 200, payload: body }));
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6";
  element.source = {
    kind: "custom",
    loader: {
      getText: async () => ({ status: 200, payload: micahContext() }),
      getLinks,
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: { sref: "Micah 6:1", status: 200, body },
  });
  expect(element.selectedRef).toBe("Micah 6:1");
  expect(connectionsState(element)).toBe("unavailable");
  expect(getLinks).toHaveBeenCalledTimes(1);
});

const restrictedKey = {
  error: "Origin is not allowed.",
  code: "origin_not_allowed",
  help: "https://developers.sefaria.org/docs/how-to-get-and-use-a-sefaria-api-key#origin_not_allowed",
};

test.each([
  {
    status: 400,
    body: { error: "Internal parameter diagnostic." },
    visitor: false,
  },
  { status: 404, body: { error: "Unknown passage." }, visitor: true },
  { status: 403, body: restrictedKey, visitor: false },
])(
  "reports Reader text HTTP $status before requesting connections",
  async ({ status, body, visitor }) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () =>
      jsonResponse(body, status),
    );
    const element = new SefariaReader();
    const listener = vi.fn<(event: Event) => void>();
    element.addEventListener("sefaria-reader-error", listener);
    element.sref = "Micah 6:8";
    element.source = {
      kind: "client",
      client: createSefariaClient({ cache: false, fetch }),
    };
    document.body.append(element);

    await vi.waitFor(() => {
      expect(listener).toHaveBeenCalledTimes(1);
      expect(element.status).toBe("error");
      const alert = element.shadowRoot?.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain(
        visitor ? body.error : `HTTP ${status}`,
      );
      if (!visitor) expect(alert?.textContent).not.toContain(body.error);
    });
    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      detail: { sref: element.sref, status, body },
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  },
);

test.each([
  { status: 200, body: { error: "Unknown links reference." }, visitor: true },
  { status: 200, body: { error: " " }, visitor: false },
  {
    status: 400,
    body: { error: "Set with_text to 0.", ref: "Micah 6:8" },
    visitor: false,
  },
  { status: 403, body: restrictedKey, visitor: false },
])(
  "reports Reader links HTTP $status without replacing loaded text",
  async ({ status, body, visitor }) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/api/v3/texts/Micah%206%3A8")
        return jsonResponse(micahTarget);
      if (url.pathname === "/api/v3/texts/Micah%206")
        return jsonResponse(micahContext());
      if (url.pathname === "/api/links/Micah%206%3A8")
        return jsonResponse(body, status);
      throw new Error(`Unexpected request: ${url.pathname}`);
    });
    const element = new SefariaReader();
    const listener = vi.fn<(event: Event) => void>();
    document.body.addEventListener("sefaria-reader-error", listener);
    try {
      element.sref = "Micah 6:8";
      element.source = {
        kind: "client",
        client: createSefariaClient({ cache: false, fetch }),
      };
      document.body.append(element);

      await vi.waitFor(() => {
        expect(listener).toHaveBeenCalledTimes(1);
        expect(element.status).toBe("error");
        const alerts = element.shadowRoot?.querySelectorAll('[role="alert"]');
        expect(alerts).toHaveLength(1);
        const alert = alerts?.[0]?.textContent;
        expect(alert).toContain(visitor ? body.error : `HTTP ${status}`);
        if (!visitor && body.error.trim() !== "")
          expect(alert).not.toContain(body.error);
        expect(
          element.shadowRoot?.querySelector("sefaria-source-card"),
        ).not.toBeNull();
      });
      expect(listener.mock.calls[0]?.[0]).toMatchObject({
        detail: { sref: "Micah 6:8", status, body },
      });
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      document.body.removeEventListener("sefaria-reader-error", listener);
    }
  },
);

test("a failed internal link keeps the committed passage and names the attempted destination", async () => {
  const failureBody = { error: "That commentary could not be found." };
  const requests: string[] = [];
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: {
      getText: async ({ sref }) => {
        requests.push(`text:${sref}`);
        if (sref === "Micah 6:8") return { status: 200, payload: micahTarget };
        if (sref === "Micah 6") return { status: 200, payload: micahContext() };
        return { status: 404, payload: failureBody };
      },
      getLinks: async ({ sref }) => {
        requests.push(`links:${sref}`);
        return { status: 200, payload: micahLinks.payload.slice(0, 1) };
      },
    },
  };
  document.body.append(element);
  const connections = () =>
    element.shadowRoot?.querySelector("sefaria-connections-panel")?.shadowRoot;
  const categoryButton = () =>
    connections()?.querySelector<HTMLButtonElement>(
      '[aria-label="Connection categories"] button[aria-pressed="false"]',
    );
  await vi.waitFor(() =>
    expect(categoryButton()).toBeInstanceOf(HTMLButtonElement),
  );
  categoryButton()?.click();
  const openButton = () =>
    connections()?.querySelector<HTMLButtonElement>("button.open");
  await vi.waitFor(() =>
    expect(openButton()).toBeInstanceOf(HTMLButtonElement),
  );
  const button = openButton();
  if (!button)
    throw new Error("The captured link must render an open control.");
  const destination = button
    .querySelector('span[lang="en"]')
    ?.textContent?.trim();
  expect(destination).toBeTruthy();
  const committedEntry = element.currentEntryId;
  button.click();

  await vi.waitFor(() => {
    expect(listener).toHaveBeenCalledTimes(1);
    const alert = element.shadowRoot?.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(
      `${destination}: ${failureBody.error}`,
    );
    expect(
      element.shadowRoot?.querySelector("sefaria-source-card"),
    ).not.toBeNull();
  });
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: { sref: destination, status: 404, body: failureBody },
  });
  expect(element.currentEntryId).toBe(committedEntry);
  expect(element.selectedRef).toBe("Micah 6:8");
  expect(element.readerError).toContain(failureBody.error);
  element.layout = "stacked";
  await element.updateComplete;
  expect(element.status).toBe("error");
  expect(element.readerError).toContain(failureBody.error);
  expect(
    element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
  ).toContain(`${destination}: ${failureBody.error}`);
  expect(requests).toEqual([
    "text:Micah 6:8",
    "text:Micah 6",
    "links:Micah 6:8",
    `text:${destination}`,
  ]);
});

test("retains Reader connections only when the failed reload selects the same reference", async () => {
  const failureBody = { error: "No links for the selected passage." };
  const getLinks = vi
    .fn(
      async (_request: {
        readonly sref: string;
      }): Promise<{ status: number; payload: unknown }> => ({
        status: 200,
        payload: failureBody,
      }),
    )
    .mockResolvedValueOnce({
      status: 200,
      payload: micahLinks.payload.slice(0, 1),
    });
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: {
      getText: async ({ sref }) => ({
        status: 200,
        payload: sref === "Micah 6" ? micahContext() : micahTarget,
      }),
      getLinks,
    },
  };
  document.body.append(element);
  const panel = () =>
    element.shadowRoot?.querySelector("sefaria-connections-panel");
  await vi.waitFor(() =>
    expect(panel()?.shadowRoot?.textContent).toContain("Jewish Thought (1)"),
  );

  element.primaryVersionTitle = "Another edition";
  await vi.waitFor(() => {
    expect(listener).toHaveBeenCalledTimes(1);
    expect(panel()?.shadowRoot?.textContent).toContain("Jewish Thought (1)");
    expect(
      element.shadowRoot?.querySelector('[role="alert"]')?.textContent,
    ).toContain(failureBody.error);
  });
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: { sref: "Micah 6:8", status: 200, body: failureBody },
  });
  expect(listener.mock.calls[0]?.[0]).not.toHaveProperty("detail.keyStatus");
  expect(panel()?.hasAttribute("inert")).toBe(false);
  const controls = [...panel()!.shadowRoot!.querySelectorAll("button")];
  expect(controls.length).toBeGreaterThan(0);
  expect(controls.every((control) => control.disabled)).toBe(true);

  element.sref = "Micah 6:7";
  await vi.waitFor(() => {
    expect(listener).toHaveBeenCalledTimes(2);
    expect(panel()).toBeNull();
    expect(element.selectedRef).toBe("Micah 6:7");
  });
  expect(listener.mock.calls[1]?.[0]).toMatchObject({
    detail: { sref: "Micah 6:7", status: 200, body: failureBody },
  });
  expect(getLinks.mock.calls.map(([request]) => request.sref)).toEqual([
    "Micah 6:8",
    "Micah 6:8",
    "Micah 6:7",
  ]);
});

test("a failed selection never keeps the previous verse's connections", async () => {
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: {
      getText: async ({ sref }) => ({
        status: 200,
        payload: sref === "Micah 6" ? micahContext() : micahTarget,
      }),
      getLinks: async ({ sref }) => ({
        status: 200,
        payload:
          sref === "Micah 6:8"
            ? micahLinks.payload.slice(0, 1)
            : { error: "No links for this verse." },
      }),
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(connectionsState(element)).toBe("data"));

  element.dispatchEvent(
    new CustomEvent("sefaria-reader-source-select", {
      detail: {
        originEntryId: element.currentEntryId,
        position: [6],
        ref: "Micah 6:7",
      },
    }),
  );

  await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(1));
  await element.updateComplete;
  expect(element.selectedRef).toBe("Micah 6:7");
  expect(
    element.shadowRoot?.querySelector("sefaria-connections-panel"),
  ).toBeNull();
});

test("opening an empty passage shows it without an error or a links request", async () => {
  const empty = micahSevenContext();
  empty.versions = [];
  empty.available_versions = [];
  const getLinks = vi.fn(async () => ({ status: 200, payload: [] }));
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: {
      getText: async ({ sref }) => ({
        status: 200,
        payload:
          sref === "Micah 7"
            ? empty
            : sref === "Micah 6"
              ? micahContext()
              : micahTarget,
      }),
      getLinks,
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));

  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: { originEntryId: element.currentEntryId, targetRef: "Micah 7" },
    }),
  );

  await vi.waitFor(() => expect(element.status).toBe("empty"));
  expect(element.canGoBack).toBe(true);
  expect(listener).not.toHaveBeenCalled();
  expect(getLinks).toHaveBeenCalledTimes(1);
});

test("Reader local-data loader serves a supported root without network", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const calls: string[] = [];
  const element = new SefariaReader();
  element.sref = "Micah 6";
  element.source = {
    kind: "custom",
    loader: {
      getText: async (request) => {
        calls.push(`text:${request.sref}`);
        if (request.sref !== "Micah 6")
          throw new Error(`Unsupported ${request.sref}.`);
        return { payload: micahContext(), status: 200 };
      },
      getLinks: async (request) => {
        calls.push(`links:${request.sref}`);
        if (request.sref !== "Micah 6:1")
          throw new Error(`Unsupported ${request.sref}.`);
        return { payload: [], status: 200 };
      },
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(calls).toEqual(["text:Micah 6", "links:Micah 6:1"]);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("Reader local-data loader reports unsupported roots without browser fallback", async () => {
  const fetchSpy = vi.spyOn(globalThis, "fetch");
  const element = new SefariaReader();
  element.sref = "Micah 7";
  element.source = {
    kind: "custom",
    loader: {
      getText: async (request) => {
        throw new Error(`Unsupported local ref ${request.sref}.`);
      },
      getLinks: async () => ({ payload: [], status: 200 }),
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("error"));
  expect(element.readerError).toContain("Unsupported local ref Micah 7");
  expect(fetchSpy).not.toHaveBeenCalled();
});

test("Reader forwards language and root editions and replaces an unchanged root after preference changes", async () => {
  const requests: string[][] = [];
  const element = new SefariaReader();
  element.setAttribute("translation-language", "french");
  element.setAttribute("primary-version-title", "Deterministic example Hebrew");
  element.setAttribute("sref", "Micah 6");
  element.source = {
    kind: "custom",
    loader: {
      getText: async (request) => {
        requests.push([...request.versions]);
        const payload = micahContext();
        const translation = payload.versions.find(
          (version) => !version.isSource,
        )!;
        if (request.versions.includes("french")) {
          translation.versionTitle = "French fixture edition";
          translation.languageFamilyName = "french";
          translation.actualLanguage = "fr";
        }
        payload.available_versions = payload.versions.map((version) => ({
          ...version,
          title: payload.indexTitle,
        }));
        return { payload, status: 200 };
      },
      getLinks: async () => ({ payload: [], status: 200 }),
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(requests).toEqual([
    ["primary|Deterministic example Hebrew", "french"],
  ]);
  element.removeAttribute("translation-language");
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  expect(requests[1]).toEqual([
    "primary|Deterministic example Hebrew",
    "translation",
  ]);
});

test("Reader keeps its committed root when a new language fails or is invalid", async () => {
  const getText = vi.fn(async () => {
    if (getText.mock.calls.length > 1)
      throw new Error("Selection unavailable.");
    return { payload: micahContext(), status: 200 };
  });
  const element = new SefariaReader();
  element.sref = "Micah 6";
  element.source = {
    kind: "custom",
    loader: {
      getText,
      getLinks: async () => ({ payload: [], status: 200 }),
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  const source = getPreparedState<ReaderViewModel>(element)?.source;
  element.translationLanguage = "french";
  await vi.waitFor(() =>
    expect(element.readerError).toContain("Selection unavailable"),
  );
  expect(getPreparedState<ReaderViewModel>(element)?.source).toEqual(source);
  element.translationLanguage = " ";
  await vi.waitFor(() =>
    expect(element.readerError).toContain("language-family"),
  );
  expect(getText).toHaveBeenCalledTimes(2);
  expect(getPreparedState<ReaderViewModel>(element)?.source).toEqual(source);
});

test.each([false, true])(
  "invalid Reader language cancels pending selection (committed=%s)",
  async (committed) => {
    let complete:
      | ((value: { payload: CoreV3TextsResponse; status: number }) => void)
      | undefined;
    let pendingSignal: AbortSignal | undefined;
    let count = 0;
    const element = new SefariaReader();
    element.sref = "Micah 6";
    if (!committed) element.translationLanguage = "french";
    element.source = {
      kind: "custom",
      loader: {
        getText: async (_request, signal) => {
          count += 1;
          if (committed && count === 1)
            return { payload: micahContext(), status: 200 };
          pendingSignal = signal;
          return await new Promise((resolve) => {
            complete = resolve;
          });
        },
        getLinks: async () => ({ payload: [], status: 200 }),
      },
    };
    document.body.append(element);
    if (committed) {
      await vi.waitFor(() => expect(element.status).toBe("ready"));
      element.translationLanguage = "french";
    }
    await vi.waitFor(() => expect(complete).toBeDefined());
    const entryId = element.currentEntryId;
    element.translationLanguage = " ";
    await vi.waitFor(() =>
      expect(element.readerError).toContain("language-family"),
    );
    expect(pendingSignal?.aborted).toBe(true);
    const payload = micahContext();
    payload.versions[1]!.languageFamilyName = "french";
    payload.versions[1]!.actualLanguage = "fr";
    complete?.({ payload, status: 200 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(element.currentEntryId).toBe(entryId);
    expect(element.readerError).toContain("language-family");
    expect(element.status).toBe("error");
  },
);

test("Reader bounds target/context fallback to four text requests and one links request", async () => {
  const requests: { sref: string; versions: readonly string[] }[] = [];
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.translationLanguage = "french";
  element.source = {
    kind: "custom",
    loader: {
      getText: async (request) => {
        requests.push({ sref: request.sref, versions: request.versions });
        const payload =
          request.sref === "Micah 6:8"
            ? structuredClone(micahTarget)
            : micahContext();
        if (request.versions.includes("french")) {
          payload.versions = payload.versions.filter(
            (version) => version.isPrimary,
          );
          payload.warnings = [
            {
              french: {
                warning_code: 102,
                message: "Synthetic absence for both qualification phases.",
              },
            },
          ];
        }
        return { payload, status: 200 };
      },
      getLinks,
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(requests).toEqual([
    { sref: "Micah 6:8", versions: ["primary", "french"] },
    { sref: "Micah 6:8", versions: ["primary", "translation"] },
    { sref: "Micah 6", versions: ["primary", "french"] },
    { sref: "Micah 6", versions: ["primary", "translation"] },
  ]);
  expect(getLinks).toHaveBeenCalledTimes(1);
});

test("Reader disables fallback and propagates the policy to navigated sources", async () => {
  const requests: { sref: string; versions: readonly string[] }[] = [];
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.translationLanguage = "french";
  element.translationFallback = "none";
  element.source = {
    kind: "custom",
    loader: {
      getText: async (request) => {
        requests.push({ sref: request.sref, versions: request.versions });
        const payload =
          request.sref === "Micah 6:8"
            ? structuredClone(micahTarget)
            : micahContext();
        payload.versions = payload.versions.filter(
          (version) => version.isPrimary,
        );
        payload.warnings = [
          {
            french: {
              warning_code: 102,
              message: "Synthetic missing language.",
            },
          },
        ];
        return { payload, status: 200 };
      },
      getLinks,
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  expect(JSON.stringify(getPreparedState(element))).toContain(
    "No french text.",
  );
  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: { originEntryId: element.currentEntryId, targetRef: "Micah 6" },
    }),
  );
  await vi.waitFor(() =>
    expect(requests.map((request) => request.sref)).toContain("Micah 6"),
  );
  expect(requests).toEqual([
    { sref: "Micah 6:8", versions: ["primary", "french"] },
    { sref: "Micah 6", versions: ["primary", "french"] },
    { sref: "Micah 6", versions: ["primary", "french"] },
  ]);
  expect(getLinks).toHaveBeenCalledTimes(1);
});

test("Reader preserves its language and interrupted fallback across reconnect", async () => {
  const requests: string[][] = [];
  const element = new SefariaReader();
  element.sref = "Micah 6";
  element.translationLanguage = "french";
  element.source = {
    kind: "custom",
    loader: {
      getText: async (request) => {
        requests.push([...request.versions]);
        const payload = micahContext();
        if (requests.length === 1) {
          payload.versions = payload.versions.filter(
            (version) => version.isPrimary,
          );
          payload.warnings = [
            {
              french: {
                warning_code: 102,
                message: "Synthetic missing language.",
              },
            },
          ];
          return { payload, status: 200 };
        }
        if (requests.length === 2) return await new Promise(() => undefined);
        return { payload, status: 200 };
      },
      getLinks: async () => ({ payload: [], status: 200 }),
    },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  element.remove();
  document.body.append(element);
  await vi.waitFor(() => expect(requests).toHaveLength(3));
  expect(requests[2]).toEqual(["primary", "translation"]);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
});

test("progressive Reader loading retains history but hides an old passage after a changed root fails", async () => {
  let resolveLinks!: (response: Response) => void;
  const requests: string[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const path = decodeURIComponent(url.pathname);
    requests.push(path);
    if (path === "/api/v3/texts/Micah 6:8") {
      return jsonResponse(micahTarget);
    }
    if (path === "/api/v3/texts/Micah 6") {
      return jsonResponse(micahContext());
    }
    if (path === "/api/links/Micah 6:8") {
      return await new Promise<Response>((resolve) => {
        resolveLinks = resolve;
      });
    }
    if (path === "/api/links/Micah 6:7") {
      throw new Error("Links unavailable.");
    }
    if (path === "/api/v3/texts/Missing") {
      return jsonResponse({ error: "Unknown text." }, 404);
    }
    throw new Error(`Unexpected request: ${path}`);
  });
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "client",
    client: createSefariaClient({ cache: false, fetch: fetchMock }),
  };
  document.body.append(element);

  await vi.waitFor(() => {
    expect(
      getPreparedState<ReaderViewModel>(element)?.selectedTarget?.ref,
    ).toBe("Micah 6:8");
  });
  expect(requests).toEqual([
    "/api/v3/texts/Micah 6:8",
    "/api/v3/texts/Micah 6",
    "/api/links/Micah 6:8",
  ]);
  expect(getPreparedState<ReaderViewModel>(element)?.connections?.state).toBe(
    "component",
  );
  expect(connectionsState(element)).toBe("loading");

  element.sref = "Micah 6:8";
  await element.updateComplete;
  expect(requests).toHaveLength(3);

  resolveLinks(jsonResponse([]));
  await vi.waitFor(() => {
    expect(connectionsState(element)).not.toBe("loading");
  });

  element.sref = "Micah 6:7";
  await vi.waitFor(() => {
    expect(
      getPreparedState<ReaderViewModel>(element)?.selectedTarget?.ref,
    ).toBe("Micah 6:7");
    expect(getPreparedState<ReaderViewModel>(element)?.connections?.state).toBe(
      "unavailable",
    );
  });
  const committedEntry =
    getPreparedState<ReaderViewModel>(element)?.currentEntryId;

  const errors: Array<{ error: unknown; sref: string }> = [];
  element.addEventListener("sefaria-reader-error", (event) => {
    errors.push(
      (event as CustomEvent<{ error: unknown; sref: string }>).detail,
    );
  });
  element.sref = "Missing";
  await vi.waitFor(() => {
    expect(element.status).toBe("error");
    expect(element.shadowRoot?.textContent).toContain("Unknown text.");
  });
  expect(errors).toHaveLength(1);
  expect(errors[0]?.sref).toBe("Missing");
  expect(errors[0]?.error).toBeInstanceOf(Error);
  expect(getPreparedState<ReaderViewModel>(element)?.currentEntryId).toBe(
    committedEntry,
  );
  expect(getPreparedState<ReaderViewModel>(element)?.selectedTarget?.ref).toBe(
    "Micah 6:7",
  );
  expect(element.shadowRoot?.querySelector("sefaria-source-card")).toBeNull();
});

test("reports the original failure when a Reader root replacement fails", async () => {
  const failure = new Error("Root unavailable.");
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => {
    if (sref === "Micah 7:1") throw failure;
    return {
      payload: sref === "Micah 6" ? micahContext() : micahTarget,
      status: 200,
    };
  });
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));

  const errors: unknown[] = [];
  element.addEventListener("sefaria-reader-error", (event) => {
    errors.push((event as CustomEvent<{ error: unknown }>).detail.error);
  });
  element.sref = "Micah 7:1";
  await vi.waitFor(() => expect(errors).toHaveLength(1));
  expect(errors[0]).toBe(failure);
});

test("resumes a pending root on reconnect even after its layout changed", async () => {
  const failure = new Error("Resumed root unavailable.");
  let rootAttempts = 0;
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => {
    if (sref === "Micah 7:1") {
      if (++rootAttempts === 1) {
        return await new Promise<{ payload: CoreV3TextsResponse; status: 200 }>(
          () => {},
        );
      }
      throw failure;
    }
    return {
      payload: sref === "Micah 6" ? micahContext() : micahTarget,
      status: 200,
    };
  });
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  const errors: unknown[] = [];
  element.addEventListener("sefaria-reader-error", (event) => {
    errors.push((event as CustomEvent<{ error: unknown }>).detail.error);
  });

  element.sref = "Micah 7:1";
  await vi.waitFor(() => expect(rootAttempts).toBe(1));
  element.layout = "stacked";
  await element.updateComplete;
  const statusBeforeDisconnect = element.status;
  element.remove();
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("error"));
  expect(statusBeforeDisconnect).toBe("loading");
  expect(rootAttempts).toBe(2);
  expect(errors).toEqual([failure]);
});

test.each(["category", "page"])(
  "resumes a pending root after changing the committed connections %s",
  async (change) => {
    const link = micahLinks.payload.find((item) => "_id" in item);
    if (!link) throw new Error("Expected a text connection.");
    const links = Array.from(
      { length: CONNECTIONS_PAGE_SIZE + 1 },
      (_, index) => ({
        ...link,
        _id: `${link._id}-${index}`,
      }),
    );
    let interruptedSignal: AbortSignal | undefined;
    const textRequests: string[] = [];
    const getText = async (
      { sref }: { readonly sref: string },
      signal?: AbortSignal,
    ) => {
      textRequests.push(sref);
      if (sref === "Micah 7:1" && interruptedSignal === undefined) {
        interruptedSignal = signal;
        return await new Promise<never>(() => {});
      }
      return {
        payload:
          sref === "Micah 6"
            ? micahContext()
            : sref === "Micah 7"
              ? micahSevenContext()
              : sref === "Micah 7:1"
                ? micahSevenTarget()
                : micahTarget,
        status: 200,
      };
    };
    const linkRequests: string[] = [];
    const element = new SefariaReader();
    element.sref = "Micah 6:8";
    element.source = {
      kind: "custom",
      loader: {
        getText,
        getLinks: async ({ sref }) => {
          linkRequests.push(sref);
          return {
            payload: sref === "Micah 6:8" ? links : [],
            status: 200,
          };
        },
      },
    };
    document.body.append(element);

    const connections = () =>
      element.shadowRoot?.querySelector("sefaria-connections-panel")
        ?.shadowRoot;
    const categoryButton = () =>
      connections()?.querySelector<HTMLButtonElement>(
        '[aria-label="Connection categories"] button[aria-pressed="false"]',
      );
    const moreButton = () =>
      connections()?.querySelector<HTMLButtonElement>(
        '[aria-label="Connection pages"] button:last-child:not(:disabled)',
      );
    const expectPage = (page: number) =>
      expect(
        connections()?.querySelector('[role="status"]')?.textContent,
      ).toContain(`Page ${page}:`);
    await vi.waitFor(() =>
      expect(categoryButton()).toBeInstanceOf(HTMLButtonElement),
    );
    if (change === "page") {
      categoryButton()?.click();
      await vi.waitFor(() =>
        expect(moreButton()).toBeInstanceOf(HTMLButtonElement),
      );
    }

    element.sref = "Micah 7:1";
    await vi.waitFor(() => expect(interruptedSignal?.aborted).toBe(false));
    if (change === "category") categoryButton()?.click();
    else moreButton()?.click();
    await vi.waitFor(() => expectPage(change === "category" ? 1 : 2));
    const statusBeforeDisconnect = element.status;
    expect(linkRequests).toEqual(["Micah 6:8"]);

    element.remove();
    expect(interruptedSignal?.aborted).toBe(true);
    document.body.append(element);

    await vi.waitFor(() => {
      expect(element.selectedRef).toBe("Micah 7:1");
      expect(element.status).toBe("ready");
      expect(linkRequests).toEqual(["Micah 6:8", "Micah 7:1"]);
    });
    expect(statusBeforeDisconnect).toBe("loading");
    expect(textRequests).toEqual([
      "Micah 6:8",
      "Micah 6",
      "Micah 7:1",
      "Micah 7:1",
      "Micah 7",
    ]);
  },
);

test("resumes only interrupted links after reconnect through a host loader", async () => {
  const linkResolvers: Array<
    (value: { payload: unknown; status: number }) => void
  > = [];
  const getText = vi.fn<
    NonNullable<
      Extract<SefariaDataSource, { kind: "custom" }>["loader"]["getText"]
    >
  >(async ({ sref }) => ({
    payload: sref === "Micah 6" ? micahContext() : micahTarget,
    status: 200,
  }));
  const getLinks = vi.fn<
    NonNullable<
      Extract<SefariaDataSource, { kind: "custom" }>["loader"]["getLinks"]
    >
  >(
    async () =>
      await new Promise((resolve) => {
        linkResolvers.push(resolve);
      }),
  );
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);

  await vi.waitFor(() => {
    expect(getLinks).toHaveBeenCalledTimes(1);
  });
  expect(getText).toHaveBeenCalledTimes(2);

  element.remove();
  document.body.append(element);
  await vi.waitFor(() => {
    expect(getLinks).toHaveBeenCalledTimes(2);
  });
  expect(getText).toHaveBeenCalledTimes(2);

  linkResolvers[0]?.({ payload: { error: "Abandoned load." }, status: 400 });
  linkResolvers[1]?.({ payload: restrictedKey, status: 403 });
  await vi.waitFor(() => {
    expect(connectionsState(element)).toBe("unavailable");
    expect(listener).toHaveBeenCalledTimes(1);
  });
  expect(listener.mock.calls[0]?.[0]).toMatchObject({
    detail: { sref: "Micah 6:8", status: 403, body: restrictedKey },
  });
  expect(getText).toHaveBeenCalledTimes(2);
});

test("reconciles a changed root instead of resuming disconnected links", async () => {
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => ({
    payload:
      sref === "Micah 6"
        ? micahContext()
        : sref === "Micah 7"
          ? micahSevenContext()
          : sref === "Micah 7:1"
            ? micahSevenTarget()
            : micahTarget,
    status: 200,
  }));
  const getLinks = vi.fn(
    async () =>
      await new Promise<{ payload: unknown; status: number }>(() => {}),
  );
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(getLinks).toHaveBeenCalledTimes(1));

  element.remove();
  element.sref = "Micah 7:1";
  document.body.append(element);
  await vi.waitFor(() => {
    expect(getText.mock.calls.map(([request]) => request.sref)).toContain(
      "Micah 7:1",
    );
    expect(element.selectedRef).toBe("Micah 7:1");
  });
});

test("honors an source change made while disconnected after a completed load", async () => {
  const oldGetText = vi.fn(async ({ sref }: { readonly sref: string }) => ({
    payload: sref === "Micah 6" ? micahContext() : micahTarget,
    status: 200,
  }));
  const oldGetLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const newGetText = vi.fn(async ({ sref }: { readonly sref: string }) => ({
    payload: sref === "Micah 6" ? micahContext() : micahTarget,
    status: 200,
  }));
  const newGetLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText: oldGetText, getLinks: oldGetLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));

  element.remove();
  element.source = {
    kind: "custom",
    loader: { getText: newGetText, getLinks: newGetLinks },
  };
  await element.updateComplete;
  document.body.append(element);
  await vi.waitFor(() => expect(newGetLinks).toHaveBeenCalledTimes(1));
  expect(newGetText).toHaveBeenCalledTimes(2);
  expect(oldGetText).toHaveBeenCalledTimes(2);
});

test("disabling source stops the previous Reader controller", async () => {
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => ({
    payload: sref === "Micah 6" ? micahContext() : micahTarget,
    status: 200,
  }));
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));

  element.source = { kind: "disabled" };
  await vi.waitFor(() => expect(element.status).toBe("error"));
  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: {
        originEntryId: element.currentEntryId,
        targetRef: "Micah 6:7",
      },
    }),
  );
  await element.updateComplete;
  expect(getText).toHaveBeenCalledTimes(2);
  expect(getLinks).toHaveBeenCalledTimes(1);
  expect(element.status).toBe("error");
});

test("whitespace edits preserve Reader history and Back still makes no requests", async () => {
  const getText = vi.fn<
    NonNullable<
      Extract<SefariaDataSource, { kind: "custom" }>["loader"]["getText"]
    >
  >(async ({ sref }) => ({
    payload:
      sref === "Micah 6"
        ? micahContext()
        : sref === "Micah 6:7"
          ? micahVerse(7)
          : micahTarget,
    status: 200,
  }));
  const getLinks = vi.fn<
    NonNullable<
      Extract<SefariaDataSource, { kind: "custom" }>["loader"]["getLinks"]
    >
  >(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => {
    expect(
      getPreparedState<ReaderViewModel>(element)?.selectedTarget?.ref,
    ).toBe("Micah 6:8");
  });

  const rootEntryId =
    getPreparedState<ReaderViewModel>(element)!.currentEntryId;
  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: { originEntryId: rootEntryId, targetRef: "Micah 6:7" },
    }),
  );
  await vi.waitFor(() => {
    expect(getPreparedState<ReaderViewModel>(element)?.currentEntryId).not.toBe(
      rootEntryId,
    );
  });
  const textCalls = getText.mock.calls.length;
  const linksCalls = getLinks.mock.calls.length;

  const navigatedEntry = element.currentEntryId;
  element.sref = " Micah 6:8 ";
  await element.updateComplete;
  expect(element.currentEntryId).toBe(navigatedEntry);
  expect(element.selectedRef).toBe("Micah 6:7");
  expect(element.canGoBack).toBe(true);

  element.dispatchEvent(
    new CustomEvent("sefaria-reader-back", {
      detail: {
        originEntryId:
          getPreparedState<ReaderViewModel>(element)!.currentEntryId,
      },
    }),
  );
  await vi.waitFor(() => {
    expect(getPreparedState<ReaderViewModel>(element)?.currentEntryId).toBe(
      rootEntryId,
    );
  });
  expect(getText).toHaveBeenCalledTimes(textCalls);
  expect(getLinks).toHaveBeenCalledTimes(linksCalls);
});

test("a failed change back to the original root never reveals a navigated passage", async () => {
  let originalUnavailable = false;
  const getText = vi.fn(async ({ sref }: { sref: string }) => {
    if (sref === "Micah 6:8" && !originalUnavailable)
      return { status: 200, payload: micahTarget };
    if (sref === "Micah 6") return { status: 200, payload: micahContext() };
    if (sref === "Micah 7:1")
      return { status: 200, payload: micahSevenTarget() };
    if (sref === "Micah 7")
      return { status: 200, payload: micahSevenContext() };
    return { status: 404, payload: { error: "Unknown passage." } };
  });
  const element = new SefariaReader();
  const listener = vi.fn<(event: Event) => void>();
  element.addEventListener("sefaria-reader-error", listener);
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks: async () => ({ status: 200, payload: [] }) },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: { originEntryId: element.currentEntryId, targetRef: "Micah 7:1" },
    }),
  );
  await vi.waitFor(() => expect(element.selectedRef).toBe("Micah 7:1"));
  expect(element.canGoBack).toBe(true);

  originalUnavailable = true;
  for (const [index, sref] of ["Missing", "Micah 6:8"].entries()) {
    element.sref = sref;
    await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(index + 1));
    await element.updateComplete;
    expect(element.shadowRoot?.querySelector("sefaria-source-card")).toBeNull();
    expect(element.canGoBack).toBe(false);
  }
});

test("navigation reports an original circular rejection without freezing it", async () => {
  const error = new Error("Target unavailable.");
  const failure = Object.assign(error, { request: { error } });
  const getText = vi.fn(async ({ sref }: { sref: string }) => {
    if (sref === "Micah 6:7") throw failure;
    return {
      status: 200,
      payload: sref === "Micah 6" ? micahContext() : micahTarget,
    };
  });
  const element = new SefariaReader();
  let reported: unknown;
  element.addEventListener("sefaria-reader-error", (event) => {
    reported = (event as CustomEvent<{ error: unknown }>).detail.error;
  });
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks: async () => ({ status: 200, payload: [] }) },
  };
  document.body.append(element);
  await vi.waitFor(() => expect(element.status).toBe("ready"));
  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: { originEntryId: element.currentEntryId, targetRef: "Micah 6:7" },
    }),
  );
  await vi.waitFor(() => expect(reported).toBe(failure));
  expect(Object.isFrozen(failure)).toBe(false);
  expect(element.selectedRef).toBe("Micah 6:8");
});

test("preserves host presentation through loading and navigation", async () => {
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => ({
    payload:
      sref === "Micah 6"
        ? micahContext()
        : sref === "Micah 6:8"
          ? micahTarget
          : micahVerse(7),
    status: 200,
  }));
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.vocalizationMode = "none";
  element.layout = "stacked";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => {
    expect(element.status).toBe("ready");
  });
  expect(element.vocalizationMode).toBe("none");
  expect(element.layout).toBe("stacked");

  element.vocalizationMode = "nikkud";
  await element.updateComplete;
  const originEntryId = element.currentEntryId!;
  element.dispatchEvent(
    new CustomEvent("sefaria-reader-connection-select", {
      detail: { originEntryId, targetRef: "Micah 6:7" },
    }),
  );
  await vi.waitFor(() => {
    expect(element.selectedRef).toBe("Micah 6:7");
  });
  expect(element.vocalizationMode).toBe("nikkud");
  expect(element.layout).toBe("stacked");

  element.vocalizationMode = "none";
  await element.updateComplete;
  element.shadowRoot
    ?.querySelector<HTMLButtonElement>('[data-action="back"]')
    ?.click();
  await vi.waitFor(() => {
    expect(element.selectedRef).toBe("Micah 6:8");
  });
  expect(element.vocalizationMode).toBe("nikkud");
  expect(element.layout).toBe("stacked");
});

test("preserves presentation changes made during initial and replacement root loads", async () => {
  let resolveInitial!: (value: {
    readonly payload: CoreV3TextsResponse;
    readonly status: 200;
  }) => void;
  let resolveReplacement!: (value: {
    readonly payload: CoreV3TextsResponse;
    readonly status: 200;
  }) => void;
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => {
    if (sref === "Micah 6:8") {
      return await new Promise<{
        readonly payload: CoreV3TextsResponse;
        readonly status: 200;
      }>((resolve) => {
        resolveInitial = resolve;
      });
    }
    if (sref === "Micah 7:1") {
      return await new Promise<{
        readonly payload: CoreV3TextsResponse;
        readonly status: 200;
      }>((resolve) => {
        resolveReplacement = resolve;
      });
    }
    if (sref === "Micah 7") {
      return { payload: micahSevenContext(), status: 200 as const };
    }
    return { payload: micahContext(), status: 200 as const };
  });
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = {
    kind: "custom",
    loader: { getText, getLinks },
  };
  document.body.append(element);
  await vi.waitFor(() => {
    expect(getText).toHaveBeenCalledTimes(1);
  });

  element.vocalizationMode = "none";
  element.layout = "stacked";
  await element.updateComplete;
  resolveInitial({ payload: micahTarget, status: 200 });
  await vi.waitFor(() => {
    expect(element.status).toBe("ready");
  });
  expect(element.vocalizationMode).toBe("none");
  expect(element.layout).toBe("stacked");

  element.sref = "Micah 7:1";
  await vi.waitFor(() => {
    expect(getText).toHaveBeenCalledTimes(3);
  });
  element.vocalizationMode = "nikkud";
  element.layout = "side-by-side";
  await element.updateComplete;
  resolveReplacement({ payload: micahSevenTarget(), status: 200 });
  await vi.waitFor(() => {
    expect(element.selectedRef).toBe("Micah 7:1");
  });
  expect(element.vocalizationMode).toBe("nikkud");
  expect(element.layout).toBe("side-by-side");
});

/** Serves Micah 6 and 7 and holds every `Micah 7:1` target response until the test releases it. */
function heldMicahSevenReader() {
  const held: (() => void)[] = [];
  const getText = vi.fn(async ({ sref }: { readonly sref: string }) => {
    if (sref === "Micah 7:1") {
      await new Promise<void>((resolve) => held.push(resolve));
    }
    const payload = {
      "Micah 6": micahContext,
      "Micah 6:8": () => micahTarget,
      "Micah 7": micahSevenContext,
      "Micah 7:1": micahSevenTarget,
    }[sref];
    if (payload === undefined) throw new Error(`Unexpected text: ${sref}`);
    return { payload: payload(), status: 200 };
  });
  const getLinks = vi.fn(async () => ({ payload: [], status: 200 }));
  const element = new SefariaReader();
  element.sref = "Micah 6:8";
  element.source = { kind: "custom", loader: { getText, getLinks } };
  document.body.append(element);
  return { element, held, getText, getLinks };
}

/** Display settings on the Reader and on the source card it renders. */
function displaySettings(element: SefariaReader) {
  const card = element.shadowRoot?.querySelector("sefaria-source-card");
  return [element, card].map((target) => ({
    layout: target?.layout,
    vocalizationMode: target?.vocalizationMode,
  }));
}

test.each([
  { phase: "starting passage", moved: false },
  { phase: "starting passage", moved: true },
  { phase: "followed link", moved: false },
  { phase: "followed link", moved: true },
])(
  "keeps display changes made while a $phase loads, moved=$moved",
  async ({ phase, moved }) => {
    const { element, held, getText, getLinks } = heldMicahSevenReader();
    await vi.waitFor(() => expect(connectionsState(element)).toBe("empty"));
    const original = displaySettings(element);

    if (phase === "starting passage") {
      element.sref = "Micah 7:1";
    } else {
      element.dispatchEvent(
        new CustomEvent("sefaria-reader-connection-select", {
          detail: {
            originEntryId: element.currentEntryId,
            targetRef: "Micah 7:1",
          },
        }),
      );
    }
    await vi.waitFor(() => expect(held).toHaveLength(1));
    if (moved) {
      element.remove();
      document.body.append(element);
      await vi.waitFor(() => expect(held).toHaveLength(2));
    }
    const textCalls = getText.mock.calls.length;
    const linksCalls = getLinks.mock.calls.length;

    const changed = { layout: "stacked", vocalizationMode: "none" } as const;
    expect(original).not.toContainEqual(changed);
    Object.assign(element, changed);
    await element.updateComplete;
    expect(element.status).toBe("loading");
    expect(displaySettings(element)).toEqual([changed, changed]);
    expect(getText).toHaveBeenCalledTimes(textCalls);
    expect(getLinks).toHaveBeenCalledTimes(linksCalls);

    held.at(-1)?.();
    await vi.waitFor(() => expect(element.selectedRef).toBe("Micah 7:1"));
    await element.updateComplete;
    expect(displaySettings(element)).toEqual([changed, changed]);
    await vi.waitFor(() =>
      expect(getLinks).toHaveBeenCalledTimes(linksCalls + 1),
    );
    expect(getText).toHaveBeenCalledTimes(textCalls + 1);
    expect(getText.mock.lastCall?.[0].sref).toBe("Micah 7");
    if (phase === "starting passage") return;

    const later = {
      layout: "side-by-side",
      vocalizationMode: "nikkud",
    } as const;
    Object.assign(element, later);
    await element.updateComplete;
    expect(displaySettings(element)).toEqual([later, later]);
    element.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-action="back"]')
      ?.click();
    await vi.waitFor(() => expect(element.selectedRef).toBe("Micah 6:8"));
    await element.updateComplete;
    expect(displaySettings(element)).toEqual([changed, changed]);
    expect(getText).toHaveBeenCalledTimes(textCalls + 1);
    expect(getLinks).toHaveBeenCalledTimes(linksCalls + 1);
  },
);

test("keeps display changes made as a detached Reader returns to the page", async () => {
  const { element, held } = heldMicahSevenReader();
  await vi.waitFor(() => expect(connectionsState(element)).toBe("empty"));
  element.sref = "Micah 7:1";
  await vi.waitFor(() => expect(held).toHaveLength(1));
  element.remove();
  await element.updateComplete;

  const changed = { layout: "stacked", vocalizationMode: "none" } as const;
  document.body.append(element);
  Object.assign(element, changed);
  await vi.waitFor(() => expect(held).toHaveLength(2));
  held[1]?.();
  await vi.waitFor(() => expect(element.selectedRef).toBe("Micah 7:1"));
  await element.updateComplete;
  expect(displaySettings(element)).toEqual([changed, changed]);
});

test.each([
  { sref: "Micah 7:1", textRequests: ["Micah 7:1", "Micah 7"] },
  { sref: "Micah 6:7", textRequests: [] },
])(
  "applies display changes set together with sref $sref at once",
  async ({ sref, textRequests }) => {
    const { element, held, getText, getLinks } = heldMicahSevenReader();
    await vi.waitFor(() => expect(connectionsState(element)).toBe("empty"));
    getText.mockClear();
    getLinks.mockClear();

    const changed = { layout: "stacked", vocalizationMode: "none" } as const;
    Object.assign(element, { sref, ...changed });
    await element.updateComplete;
    expect(displaySettings(element)).toEqual([changed, changed]);

    await vi.waitFor(() =>
      expect(held).toHaveLength(textRequests.length === 0 ? 0 : 1),
    );
    held[0]?.();
    await vi.waitFor(() => expect(element.selectedRef).toBe(sref));
    await vi.waitFor(() => expect(getLinks).toHaveBeenCalledOnce());
    await element.updateComplete;
    expect(displaySettings(element)).toEqual([changed, changed]);
    expect(getText.mock.calls.map(([request]) => request.sref)).toEqual(
      textRequests,
    );
  },
);
