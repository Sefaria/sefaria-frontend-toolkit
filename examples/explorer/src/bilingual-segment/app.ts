import { createSefariaClient } from "@sefaria/api-client";
import "@sefaria/web-components";
import type {
  BilingualSegmentRequest,
  SefariaDataSource,
  SefariaBilingualSegment,
} from "@sefaria/web-components";
import { setOptionalElementAttribute } from "../../../../demos/live-demo-core.js";

/** Controls the interactive live bilingual-segment demonstration. */
export interface BilingualSegmentLiveDemo {
  /** Loads the current form values. */
  readonly loadCurrentRequest: () => Promise<void>;
}

/** Connects the demo form, presets, and display controls to the production factory. */
export function startBilingualSegmentLiveDemo(
  root: Document,
  source: SefariaDataSource = {
    kind: "client",
    client: createSefariaClient(),
  },
): BilingualSegmentLiveDemo {
  const form = requireElement<HTMLFormElement>(root, "#bilingual-request-form");
  const trefInput = requireNamedInput(form, "tref");
  const primaryTitleInput = requireNamedInput(form, "primaryVersionTitle");
  const translationTitleInput = requireNamedInput(
    form,
    "translationVersionTitle",
  );
  const submitButton = requireElement<HTMLButtonElement>(
    form,
    'button[type="submit"]',
  );
  const displayForm = requireElement<HTMLFormElement>(root, "#display-form");
  const requestState = requireElement<HTMLElement>(root, "#request-state");
  const result = requireElement<SefariaBilingualSegment>(
    root,
    "#bilingual-result",
  );
  let activeLoad = 0;
  result.addEventListener("sefaria-bilingual-segment-error", (event) => {
    console.error(
      (event as CustomEvent<{ readonly error: unknown }>).detail.error,
    );
  });

  const applyDisplaySettings = (): void => {
    const values = new FormData(displayForm);
    result.setAttribute(
      "content-language",
      readContentLanguage(values.get("contentLanguage")),
    );
    result.setAttribute("layout", readLayout(values.get("layout")));
    result.setAttribute("side-order", readSideOrder(values.get("sideOrder")));
    result.setAttribute(
      "vocalization-mode",
      readVocalizationMode(values.get("vocalizationMode")),
    );
  };

  const loadCurrentRequest = async (): Promise<void> => {
    const request = createRequest(
      trefInput.value,
      primaryTitleInput.value,
      translationTitleInput.value,
    );
    const loadId = ++activeLoad;

    requestState.dataset.state = "loading";
    requestState.textContent = `Loading ${formatRequest(request)} from Sefaria.`;
    submitButton.disabled = true;
    result.source = source;
    if (result.sref === request.tref) {
      result.setAttribute("sref", "");
      await result.updateComplete;
    }
    setOptionalElementAttribute(
      result,
      "primary-version-title",
      request.primary?.versionTitle,
    );
    setOptionalElementAttribute(
      result,
      "translation-version-title",
      request.translation?.versionTitle,
    );
    result.setAttribute("sref", request.tref);

    await waitForTerminalStatus(result, loadId, () => activeLoad);
    if (loadId !== activeLoad) return;

    if (result.status !== "error") {
      requestState.dataset.state = result.status;
      requestState.textContent = `${formatRequest(request)} produced ${result.status}.`;
    } else {
      requestState.dataset.state = "error";
      requestState.textContent = `${formatRequest(request)} could not complete.`;
    }

    submitButton.disabled = false;
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void loadCurrentRequest();
  });

  displayForm.addEventListener("change", applyDisplaySettings);
  applyDisplaySettings();

  for (const preset of root.querySelectorAll<HTMLButtonElement>(
    "[data-demo-request]",
  )) {
    preset.addEventListener("click", () => {
      trefInput.value = preset.dataset.tref ?? "";
      primaryTitleInput.value = preset.dataset.primaryVersionTitle ?? "";
      translationTitleInput.value =
        preset.dataset.translationVersionTitle ?? "";
      form.requestSubmit();
    });
  }

  async function waitForTerminalStatus(
    result: SefariaBilingualSegment,
    loadId: number,
    activeLoad: () => number,
  ): Promise<void> {
    await result.updateComplete;
    while (loadId === activeLoad() && result.status === "loading") {
      await new Promise((resolve) => setTimeout(resolve));
      await result.updateComplete;
    }
  }

  return { loadCurrentRequest };
}

function createRequest(
  tref: string,
  primaryVersionTitle: string,
  translationVersionTitle: string,
): BilingualSegmentRequest {
  const primary = primaryVersionTitle.trim();
  const translation = translationVersionTitle.trim();
  return {
    tref: tref.trim(),
    ...(primary.length === 0 ? {} : { primary: { versionTitle: primary } }),
    ...(translation.length === 0
      ? {}
      : { translation: { versionTitle: translation } }),
  };
}

function formatRequest(request: BilingualSegmentRequest): string {
  const editions = [
    request.primary === undefined
      ? "primary"
      : `primary | ${request.primary.versionTitle}`,
    request.translation === undefined
      ? "translation"
      : `translation | ${request.translation.versionTitle}`,
  ];
  return `${request.tref} (${editions.join(", ")})`;
}

function readContentLanguage(
  value: FormDataEntryValue | null,
): SefariaBilingualSegment["contentLanguage"] {
  return value === "primary" || value === "translation" ? value : "both";
}

function readLayout(
  value: FormDataEntryValue | null,
): SefariaBilingualSegment["layout"] {
  return value === "stacked" || value === "side-by-side" ? value : "auto";
}

function readSideOrder(
  value: FormDataEntryValue | null,
): SefariaBilingualSegment["sideOrder"] {
  return value === "translation-first" ? value : "primary-first";
}

function readVocalizationMode(
  value: FormDataEntryValue | null,
): SefariaBilingualSegment["vocalizationMode"] {
  return value === "nikkud" || value === "none" ? value : "taamim_and_nikkud";
}

function requireNamedInput(
  form: HTMLFormElement,
  name: string,
): HTMLInputElement {
  const input = form.elements.namedItem(name);
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`The ${name} input is missing.`);
  }
  return input;
}

function requireElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) {
    throw new Error(`The demo requires ${selector}.`);
  }
  return element;
}
