import { createSefariaClient, type SefariaClient } from "@sefaria/api-client";
import "@sefaria/web-components";
import type {
  SefariaComponentErrorDetail,
  SefariaDataSource,
  SefariaReader,
} from "@sefaria/web-components";

/** Browser controls exposed for qualification of the supported reader path. */
export interface ControlledReaderDemo {
  /** Opens an initial or replacement root on one persistent controller. */
  readonly navigate: (targetRef: string) => Promise<void>;
  /** Removes host listeners and disposes controller-owned work. */
  readonly dispose: () => void;
}

/** Starts the ordinary-website demonstration of the supported reader API. */
export function startControlledReader(
  root: Document,
  client: SefariaClient = createSefariaClient(),
): ControlledReaderDemo {
  const form = requireElement<HTMLFormElement>(root, "#reader-form");
  const tref = requireInput(form, "tref");
  const status = requireElement<HTMLElement>(root, "#status");
  const bookmarkStatus = requireElement<HTMLElement>(root, "#bookmark-status");
  const vocalizationMode = requireElement<HTMLSelectElement>(
    root,
    "#vocalization-mode",
  );
  const workspace = requireElement<HTMLElement>(root, "#workspace");
  const reader = document.createElement("sefaria-reader") as SefariaReader;
  const bookmarkAction = document.createElement("button");
  bookmarkAction.type = "button";
  bookmarkAction.slot = "toolbar-actions";
  bookmarkAction.className = "reader-bookmark";
  bookmarkAction.disabled = true;
  bookmarkAction.textContent = "Bookmark selected text";
  reader.append(bookmarkAction);
  workspace.dataset.surface = "reader";
  workspace.replaceChildren(reader);

  const source: SefariaDataSource = { kind: "client", client };
  reader.source = source;
  let generation = 0;
  let selection = 0;
  let disposed = false;

  const renderStatus = (attemptedRoot?: string): void => {
    const bookmarkTarget = reader.selectedRef;
    bookmarkAction.disabled =
      reader.status === "loading" || bookmarkTarget === undefined;
    bookmarkAction.textContent =
      bookmarkTarget === undefined
        ? "Bookmark selected text"
        : `Bookmark ${bookmarkTarget}`;
    if (reader.status === "error") {
      status.textContent =
        reader.currentEntryId !== undefined
          ? `${reader.selectedRef ?? "Reader"} remains open.`
          : `${attemptedRoot ?? reader.sref} could not be opened.`;
    } else if (reader.status === "loading") {
      status.textContent = `Opening ${reader.sref}.`;
    } else if (reader.status === "ready") {
      status.textContent = `Showing ${reader.selectedRef ?? "Reader"}.`;
    } else if (reader.currentEntryId !== undefined) {
      status.textContent = `No text to show for ${attemptedRoot ?? reader.sref}.`;
    }
  };
  const synchronizeSelection = async (
    targetRef: string,
    actionGeneration: number,
  ): Promise<void> => {
    const currentSelection = ++selection;
    await new Promise((resolve) => setTimeout(resolve));
    while (
      !disposed &&
      actionGeneration === generation &&
      currentSelection === selection
    ) {
      await reader.updateComplete;
      if (
        reader.status === "error" ||
        reader.status === "empty" ||
        (reader.status === "ready" && reader.selectedRef === targetRef)
      ) {
        renderStatus(targetRef);
        return;
      }
      await new Promise((resolve) => setTimeout(resolve));
    }
  };
  const onSourceSelect = (event: Event): void => {
    const targetRef = (event as CustomEvent<{ readonly ref: string }>).detail
      .ref;
    status.textContent = `Opening ${targetRef}.`;
    void synchronizeSelection(targetRef, generation);
  };
  const onConnectionSelect = (event: Event): void => {
    const targetRef = (event as CustomEvent<{ readonly targetRef: string }>)
      .detail.targetRef;
    status.textContent = `Opening ${targetRef}.`;
    void synchronizeSelection(targetRef, generation);
  };
  const onHistoryChange = (): void => {
    selection += 1;
    queueMicrotask(() => {
      void reader.updateComplete.then(() => {
        if (!disposed) renderStatus();
      });
    });
  };
  const onReaderError = (event: Event): void => {
    renderStatus(
      (event as CustomEvent<SefariaComponentErrorDetail>).detail.sref,
    );
  };
  reader.addEventListener("sefaria-reader-source-select", onSourceSelect);
  reader.addEventListener(
    "sefaria-reader-connection-select",
    onConnectionSelect,
  );
  reader.addEventListener("sefaria-reader-history-activate", onHistoryChange);
  reader.addEventListener("sefaria-reader-back", onHistoryChange);
  reader.addEventListener("sefaria-reader-error", onReaderError);

  const navigate = async (targetRef: string): Promise<void> => {
    const normalized = targetRef.trim();
    if (normalized.length === 0) return;
    const currentGeneration = ++generation;
    bookmarkAction.disabled = true;
    status.textContent = `Opening ${normalized}.`;
    reader.setAttribute(
      "vocalization-mode",
      readVocalizationMode(vocalizationMode.value),
    );
    reader.setAttribute("sref", normalized);
    await waitForReader(
      reader,
      normalized,
      currentGeneration,
      () => generation,
    );
    if (currentGeneration !== generation) return;
    renderStatus(normalized);
    if (reader.status !== "error" && reader.currentEntryId !== undefined) {
      tref.value = normalized;
    }
  };

  const onSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    void navigate(tref.value);
  };
  form.addEventListener("submit", onSubmit);
  const onVocalizationChange = (): void => {
    reader.setAttribute(
      "vocalization-mode",
      readVocalizationMode(vocalizationMode.value),
    );
  };
  vocalizationMode.addEventListener("change", onVocalizationChange);
  const onBookmark = (): void => {
    if (reader.status === "loading") return;
    const targetRef = reader.selectedRef;
    if (targetRef === undefined) return;
    bookmarkStatus.textContent = `Bookmarked ${targetRef} in this page.`;
  };
  bookmarkAction.addEventListener("click", onBookmark);

  return {
    navigate,
    dispose: () => {
      disposed = true;
      generation += 1;
      form.removeEventListener("submit", onSubmit);
      vocalizationMode.removeEventListener("change", onVocalizationChange);
      bookmarkAction.removeEventListener("click", onBookmark);
      reader.removeEventListener(
        "sefaria-reader-source-select",
        onSourceSelect,
      );
      reader.removeEventListener(
        "sefaria-reader-connection-select",
        onConnectionSelect,
      );
      reader.removeEventListener(
        "sefaria-reader-history-activate",
        onHistoryChange,
      );
      reader.removeEventListener("sefaria-reader-back", onHistoryChange);
      reader.removeEventListener("sefaria-reader-error", onReaderError);
      workspace.replaceChildren();
    },
  };
}

async function waitForReader(
  reader: SefariaReader,
  requestedRoot: string,
  generation: number,
  currentGeneration: () => number,
): Promise<void> {
  while (generation === currentGeneration()) {
    await reader.updateComplete;
    if (reader.status === "error") return;
    if (
      reader.currentEntryId !== undefined &&
      reader.sref === requestedRoot &&
      (reader.status === "ready" || reader.status === "empty")
    ) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve));
  }
}

function readVocalizationMode(
  value: string,
): SefariaReader["vocalizationMode"] {
  return value === "nikkud" || value === "none" ? value : "taamim_and_nikkud";
}

function requireInput(form: HTMLFormElement, name: string): HTMLInputElement {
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
  if (!element) throw new Error(`The controlled reader requires ${selector}.`);
  return element;
}
