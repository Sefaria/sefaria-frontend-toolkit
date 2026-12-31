import {
  createSefariaClient,
  related,
  text,
  type CoreV3TextsResponse,
  type SefariaClient,
} from "@sefaria/api-client";
import "@sefaria/web-components";
import type {
  SefariaConnectionsPanel,
  SefariaSourceCard,
  SefariaDataSource,
} from "@sefaria/web-components";

/** Host controls exposed for browser qualification and manual use. */
export interface ConnectionsDemo {
  /** Opens a target in its server-provided context and loads first-segment links. */
  readonly navigate: (
    targetRef: string,
    revealSelection?: boolean,
  ) => Promise<void>;
  /** Removes host listeners and aborts active operations. */
  readonly dispose: () => void;
}

/** Starts the standalone reader/connections host with explicit request ownership. */
export function startConnectionsDemo(
  root: Document,
  client: SefariaClient = createSefariaClient(),
): ConnectionsDemo {
  const form = requireElement<HTMLFormElement>(root, "#reader-form");
  const tref = requireInput(form, "tref");
  const sourceReader = requireElement<SefariaSourceCard>(root, "#reader");
  const connections = requireElement<SefariaConnectionsPanel>(
    root,
    "#connections",
  );
  const showPreviews = requireElement<HTMLInputElement>(root, "#show-previews");
  const metadataOnly = requireElement<HTMLInputElement>(root, "#metadata-only");
  const contentLanguage = requireElement<HTMLSelectElement>(
    root,
    "#content-language",
  );
  const showAddressLabels = requireElement<HTMLInputElement>(
    root,
    "#show-address-labels",
  );
  const layout = requireElement<HTMLSelectElement>(root, "#layout");
  const sideOrder = requireElement<HTMLSelectElement>(root, "#side-order");
  const vocalizationMode = requireElement<HTMLSelectElement>(
    root,
    "#vocalization-mode",
  );
  const status = requireElement<HTMLElement>(root, "#status");
  const hostError = requireElement<HTMLElement>(root, "#host-error");
  const requestCounts = requireElement<HTMLElement>(root, "#request-counts");
  const sourceProbe = document.createElement(
    "sefaria-source-card",
  ) as SefariaSourceCard;
  sourceProbe.hidden = true;
  root.body.append(sourceProbe);

  let controller: AbortController | undefined;
  let operation = 0;
  /** The operation whose links the panel is loading or showing. */
  let panelOperation = 0;
  let textRequests = 0;
  let linksRequests = 0;
  let capturedSource:
    | {
        readonly sref: string;
        readonly payload: CoreV3TextsResponse;
      }
    | undefined;

  sourceReader.setAttribute("selectable", "");
  const sourceDataSource = {
    kind: "custom" as const,
    loader: {
      getText: async (
        request: {
          readonly sref: string;
          readonly versions: readonly string[];
          readonly returnFormat: "default";
        },
        signal: AbortSignal,
      ) => {
        textRequests += 1;
        updateCounts();
        const result = await text.getV3Texts({
          client,
          path: { tref: request.sref },
          query: {
            version: [...request.versions],
            return_format: request.returnFormat,
          },
          signal,
        });
        if (result.data !== undefined) {
          capturedSource = { sref: request.sref, payload: result.data };
          return { payload: result.data, status: 200 };
        }
        if (result.error !== undefined && result.response !== undefined) {
          return {
            payload: result.error,
            status: result.response.status,
          };
        }
        throw new Error("The v3 texts request returned no result.");
      },
    },
  };
  sourceProbe.source = sourceDataSource;
  const connectionsSource: SefariaDataSource = {
    kind: "custom",
    loader: {
      getLinks: async (request, signal) => {
        const result = await related.getLinks({
          client,
          path: { tref: request.sref },
          query: {
            with_text: request.withText ? "1" : "0",
            with_sheet_links: "0",
          },
          signal,
        });
        if (result.data !== undefined) {
          return { payload: result.data, status: 200 };
        }
        if (result.error !== undefined && result.response !== undefined) {
          return { payload: result.error, status: result.response.status };
        }
        throw new Error(
          "The links request returned no data or documented error.",
        );
      },
    },
  };
  connections.source = connectionsSource;
  connections.showPreviews = showPreviews.checked;

  const updateCounts = (): void => {
    requestCounts.textContent =
      `${textRequests} text request${textRequests === 1 ? "" : "s"}; ` +
      `${linksRequests} links request${linksRequests === 1 ? "" : "s"}.`;
  };

  const showError = (error: unknown): void => {
    hostError.hidden = false;
    hostError.textContent =
      error instanceof Error ? error.message : String(error);
  };

  const clearError = (): void => {
    hostError.hidden = true;
    hostError.textContent = "";
  };
  const onConnectionsError = (event: Event): void => {
    console.error(
      (event as CustomEvent<{ readonly error: unknown }>).detail.error,
    );
  };
  const loadLinks = async (
    ref: string,
    withText: boolean,
    expectedOperation: number,
    signal: AbortSignal,
  ): Promise<boolean> => {
    if (signal.aborted || expectedOperation !== operation) {
      return false;
    }
    panelOperation = expectedOperation;
    linksRequests += 1;
    updateCounts();
    // A new source object reloads even the same reference, and the panel keeps its links if that fails.
    connections.source = { ...connectionsSource };
    connections.removeAttribute("category");
    connections.setAttribute("page", "0");
    connections.withText = withText;
    connections.setAttribute("sref", ref);
    return await waitForConnections(
      connections,
      () => !signal.aborted && expectedOperation === operation,
    );
  };

  const loadSource = async (
    ref: string,
    signal: AbortSignal,
  ): Promise<CoreV3TextsResponse> => {
    sourceProbe.data = undefined;
    if (sourceProbe.sref === ref) {
      sourceProbe.setAttribute("sref", "");
      await sourceProbe.updateComplete;
    }
    sourceProbe.setAttribute("sref", ref);
    await waitForSource(sourceProbe, ref, signal);
    if (capturedSource?.sref !== ref) {
      throw new Error(`Source source did not retain ${ref}.`);
    }
    return capturedSource.payload;
  };

  const navigate = async (
    targetRef: string,
    revealSelection = true,
  ): Promise<void> => {
    controller?.abort();
    const currentController = new AbortController();
    controller = currentController;
    const expectedOperation = ++operation;
    const normalizedTarget = targetRef.trim();
    const abandon = (error: unknown): void => {
      currentController.abort();
      if (panelOperation === expectedOperation) {
        connections.setAttribute("sref", "");
      }
      if (expectedOperation !== operation) return;
      status.textContent = `${normalizedTarget} could not be opened.`;
      showError(error);
    };
    clearError();
    status.textContent = `Opening ${normalizedTarget} in context.`;
    try {
      const target = await loadSource(
        normalizedTarget,
        currentController.signal,
      );
      if (expectedOperation !== operation) {
        return;
      }
      const resolvedFirstRef = firstCanonicalRef(target.ref);
      const contextRef =
        target.isSpanning && target.spanningRefs?.[0] !== undefined
          ? target.spanningRefs[0]
          : target.sectionRef;
      if (contextRef === undefined) {
        throw new Error(
          `${target.ref} did not provide a contextual reference.`,
        );
      }
      let contextualPromise: Promise<CoreV3TextsResponse>;
      let linksLoaded: Promise<boolean> | undefined;
      const startLinks = (ref: string) =>
        loadLinks(
          ref,
          !metadataOnly.checked,
          expectedOperation,
          currentController.signal,
        );
      if (target.isSpanning) {
        contextualPromise = loadSource(contextRef, currentController.signal);
      } else {
        contextualPromise =
          target.ref === contextRef
            ? Promise.resolve(target)
            : loadSource(contextRef, currentController.signal);
        linksLoaded = startLinks(resolvedFirstRef);
      }
      let contextual: CoreV3TextsResponse;
      try {
        contextual = await contextualPromise;
      } catch (error) {
        abandon(error);
        return;
      }
      if (expectedOperation !== operation) {
        abandon(currentController.signal.reason);
        return;
      }
      linksLoaded ??= startLinks(resolvedFirstRef);
      const selectedPosition = selectedPositionFor(resolvedFirstRef);
      if (!hasTextAt(contextual, selectedPosition)) {
        abandon(
          new Error(
            `${resolvedFirstRef} is not a selectable row in ${contextual.ref}.`,
          ),
        );
        return;
      }

      sourceReader.setAttribute("sref", contextual.ref);
      sourceReader.data = contextual;
      sourceReader.selectedPosition = selectedPosition;
      await sourceReader.updateComplete;
      const committedSection = contextual.ref;
      status.textContent = `Showing ${committedSection}; loading connections for ${resolvedFirstRef}.`;
      if (revealSelection) {
        await sourceReader.revealSelection();
      }
      if (expectedOperation === operation) {
        const loaded = await linksLoaded;
        if (expectedOperation !== operation) return;
        tref.value = normalizedTarget;
        status.textContent = loaded
          ? `Showing ${committedSection}; selected ${resolvedFirstRef}.`
          : `Showing ${committedSection}; connections for ${resolvedFirstRef} could not be loaded.`;
      }
    } catch (error) {
      if (currentController.signal.aborted || expectedOperation !== operation) {
        return;
      }
      status.textContent = `${normalizedTarget} could not be opened.`;
      showError(error);
    }
  };

  const onSubmit = (event: SubmitEvent): void => {
    event.preventDefault();
    void navigate(tref.value);
  };
  const onSourceSelect = (event: Event): void => {
    const detail = (
      event as CustomEvent<{
        readonly position: readonly number[];
        readonly ref: string;
      }>
    ).detail;
    controller?.abort();
    const currentController = new AbortController();
    controller = currentController;
    const expectedOperation = ++operation;
    clearError();
    sourceReader.selectedPosition = detail.position;
    status.textContent = `Loading connections for ${detail.ref}.`;
    void loadLinks(
      detail.ref,
      !metadataOnly.checked,
      expectedOperation,
      currentController.signal,
    ).then((loaded) => {
      if (expectedOperation !== operation) return;
      status.textContent = loaded
        ? `Selected ${detail.ref}.`
        : `Connections for ${detail.ref} could not be loaded.`;
    });
  };
  const onPreviewRequest = (): void => {
    clearError();
    linksRequests += 1;
    updateCounts();
  };
  const onConnectionSelect = (event: Event): void => {
    const detail = (event as CustomEvent<{ readonly targetRef: string }>)
      .detail;
    void navigate(detail.targetRef);
  };
  const onDisplayChange = (): void => {
    sourceReader.setAttribute(
      "content-language",
      contentLanguage.value === "primary" ||
        contentLanguage.value === "translation"
        ? contentLanguage.value
        : "both",
    );
    sourceReader.setAttribute(
      "layout",
      layout.value === "stacked" || layout.value === "side-by-side"
        ? layout.value
        : "auto",
    );
    sourceReader.setAttribute(
      "side-order",
      sideOrder.value === "translation-first"
        ? "translation-first"
        : "primary-first",
    );
    sourceReader.showAddressLabels = showAddressLabels.checked;
    connections.showPreviews = showPreviews.checked;
    const mode =
      vocalizationMode.value === "nikkud" || vocalizationMode.value === "none"
        ? vocalizationMode.value
        : "taamim_and_nikkud";
    sourceReader.setAttribute("vocalization-mode", mode);
    connections.setAttribute("vocalization-mode", mode);
  };

  form.addEventListener("submit", onSubmit);
  sourceReader.addEventListener("sefaria-source-select", onSourceSelect);
  connections.addEventListener("sefaria-connection-select", onConnectionSelect);
  connections.addEventListener(
    "sefaria-connections-panel-error",
    onConnectionsError,
  );
  connections.addEventListener(
    "sefaria-connections-preview-request",
    onPreviewRequest,
  );
  const displayControls = [
    showPreviews,
    contentLanguage,
    showAddressLabels,
    layout,
    sideOrder,
    vocalizationMode,
  ];
  for (const control of displayControls) {
    control.addEventListener("change", onDisplayChange);
  }
  onDisplayChange();
  updateCounts();

  return {
    navigate,
    dispose: () => {
      controller?.abort();
      connections.setAttribute("sref", "");
      sourceProbe.remove();
      form.removeEventListener("submit", onSubmit);
      sourceReader.removeEventListener("sefaria-source-select", onSourceSelect);
      connections.removeEventListener(
        "sefaria-connections-preview-request",
        onPreviewRequest,
      );
      connections.removeEventListener(
        "sefaria-connection-select",
        onConnectionSelect,
      );
      connections.removeEventListener(
        "sefaria-connections-panel-error",
        onConnectionsError,
      );
      for (const control of displayControls) {
        control.removeEventListener("change", onDisplayChange);
      }
    },
  };
}

async function waitForSource(
  source: SefariaSourceCard,
  expectedRef: string,
  signal: AbortSignal,
): Promise<void> {
  let sourceError: unknown;
  const onError = (event: Event): void => {
    const detail = (
      event as CustomEvent<{
        readonly error: unknown;
        readonly sref: string;
      }>
    ).detail;
    if (detail.sref === expectedRef) sourceError = detail.error;
  };
  const onAbort = (): void => {
    if (source.sref === expectedRef) source.setAttribute("sref", "");
  };
  source.addEventListener("sefaria-source-card-error", onError);
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    await source.updateComplete;
    while (!signal.aborted && source.status === "loading") {
      await new Promise((resolve) => setTimeout(resolve));
      await source.updateComplete;
    }
    signal.throwIfAborted();
    if (source.status === "empty") {
      throw new Error(`No text to show for ${expectedRef}.`);
    }
    if (source.status === "error" && sourceError !== undefined) {
      console.error(sourceError);
      // This card is hidden, so the host repeats its visitor message.
      const alert = source.shadowRoot?.querySelector('[role="alert"]');
      throw new Error(
        alert?.textContent?.trim() || `${expectedRef} couldn't be loaded.`,
      );
    }
  } finally {
    source.removeEventListener("sefaria-source-card-error", onError);
    signal.removeEventListener("abort", onAbort);
  }
}

/** Waits for the panel, which shows its own alert when loading fails. */
async function waitForConnections(
  connections: SefariaConnectionsPanel,
  isCurrent: () => boolean,
): Promise<boolean> {
  await connections.updateComplete;
  while (isCurrent() && connections.status === "loading") {
    await new Promise((resolve) => setTimeout(resolve));
    await connections.updateComplete;
  }
  return isCurrent() && connections.status !== "error";
}

function firstCanonicalRef(ref: string): string {
  return ref.replace(/-\d+(?::\d+)*$/u, "");
}

function selectedPositionFor(ref: string): readonly number[] {
  const match = /:(\d+)$/u.exec(ref);
  return match === null ? [] : [Number(match[1]) - 1];
}

function hasTextAt(
  payload: CoreV3TextsResponse,
  position: readonly number[],
): boolean {
  return payload.versions.some((version) => {
    let value: unknown = version.text;
    for (const index of position) {
      if (!Array.isArray(value)) return false;
      value = value[index];
    }
    return typeof value === "string" && value.trim().length > 0;
  });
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
  if (!element) {
    throw new Error(`The demo requires ${selector}.`);
  }
  return element;
}
