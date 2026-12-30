import {
  css,
  html,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import type { VocalizationMode } from "@sefaria/text-transform";

import type {
  BilingualPairContentLanguage,
  BilingualPairLayout,
  BilingualPairSideOrder,
} from "./bilingual-pair.js";
import type { SefariaDataSource } from "./data-source.js";
import { resolveSefariaDataSource } from "./data-source-state.js";
import { optionalStringConverter } from "./attribute-converters.js";
import { serializeSourceCardSelectors } from "./source-card-request.js";
import type { SourceCardRequest } from "./source-card.js";
import {
  normalizeTranslationFallback,
  normalizeTranslationLanguage,
} from "./translation-selection.js";
import { bindReaderController } from "./bindings.js";
import {
  connectionSelectionLabels,
  readOnlyConnections,
  getPreparedState,
  getPreparedStatus,
  prepared,
  setPreparedState,
} from "./prepared-state.js";
import "./connections-panel-element.js";
import {
  createCustomReaderRecordLoader,
  createSefariaReaderRecordLoader,
  loadReaderControllerProgressively,
  readerLoadCause,
  type ReaderController,
  type ReaderControllerSuspension,
  type ReaderLoadPhase,
  type ReaderSourceProgress,
} from "./reader-controller.js";
import {
  captureLoadInputs,
  componentLoadErrorDetail,
  componentLoadMessage,
  GENERAL_LOAD_MESSAGE,
  warnIgnoredKey,
  type SefariaComponentErrorDetail,
} from "./load-errors.js";
import type { ReaderPresentationPatch } from "./reader-session.js";
import "./source-card-element.js";
import {
  SefariaElement,
  type SefariaElementStatus,
} from "./sefaria-element.js";
import type { ConnectionsViewModel } from "./connections-panel.js";
import type { ReaderPane, ReaderViewModel } from "./reader.js";
import { assertVocalizationMode } from "./vocalization-display.js";

interface SourceSelectDetail {
  readonly position: readonly number[];
  readonly ref: string;
}

interface ConnectionsCategoryDetail {
  readonly category: string | null;
}

interface ConnectionsPageDetail {
  readonly page: number;
}

interface ConnectionSelectDetail {
  readonly id: string;
  readonly targetRef: string;
}

/** The one failure the Reader currently reports. A new load, entry or failure replaces it. */
type ReaderFailure =
  | {
      /** An API load failed, and an error event was fired. */
      readonly kind: "load";
      readonly phase: ReaderLoadPhase;
      readonly visitorMessage: string;
      readonly developerMessage: string;
      /** Whether the committed passage belongs to a different request. */
      readonly hidesPassage: boolean;
    }
  | {
      /** The controller rejected a reader action without loading anything. */
      readonly kind: "action";
      readonly visitorMessage: string;
      readonly developerMessage: string;
    };

/**
 * Shows a passage with its connected texts. Readers can move between them.
 *
 * @empty A Reader without `sref` is blank. A valid empty starting passage shows the Source Card's absence message without requesting connections. Both have status `empty`. A missing pane shows `Source text is not available for this entry.` or `Connections are not available for this entry.` A valid links response with no text connections shows the Connections Panel's empty message.
 * @fires sefaria-reader-back - Requests navigation to the previous entry. Call `preventDefault()` to stop the Reader from going back.
 * @eventDetail sefaria-reader-back - `originEntryId`, the entry the Reader was showing
 * @fires sefaria-reader-history-activate - Asks to return to one saved history entry. Call `preventDefault()` to stop the Reader from returning to that entry.
 * @eventDetail sefaria-reader-history-activate - `originEntryId` is the entry the Reader was showing. `entryId` is the history entry chosen. `label` is its label.
 * @fires sefaria-reader-pane-change - Asks to show a different pane in the compact layout. Call `preventDefault()` to stop the Reader from switching pane.
 * @eventDetail sefaria-reader-pane-change - `originEntryId` is the entry the Reader was showing. `pane` is `"source"` or `"connections"`.
 * @fires sefaria-reader-chat-export - Asks your page to send a reference to chat. Call `preventDefault()` to do nothing. The Reader has no default action. Your page handles the export.
 * @eventDetail sefaria-reader-chat-export - `originEntryId` is the entry the Reader was showing. `targetRef` is the reference to send.
 * @fires sefaria-reader-source-select - Reports that a reader selected one item in the source card. Call `preventDefault()` to stop the Reader from selecting that segment.
 * @eventDetail sefaria-reader-source-select - `originEntryId` is the entry the Reader was showing. `position` and `ref` are the same as in `sefaria-source-select`.
 * @fires sefaria-reader-connections-category-change - Asks to show a different connection category. Call `preventDefault()` to stop the Reader from switching category.
 * @eventDetail sefaria-reader-connections-category-change - `originEntryId` is the entry the Reader was showing. `category` is the same as in `sefaria-connections-category-change`.
 * @fires sefaria-reader-connections-page-change - Asks to show a different connection page. Call `preventDefault()` to stop the Reader from changing page.
 * @eventDetail sefaria-reader-connections-page-change - `originEntryId` is the entry the Reader was showing. `page` is the same as in `sefaria-connections-page-change`.
 * @fires sefaria-reader-connection-select - Reports that a reader selected one connected reference. Call `preventDefault()` to stop the Reader from opening the connected text.
 * @eventDetail sefaria-reader-connection-select - `originEntryId` is the entry the Reader was showing. `id` and `targetRef` are the same as in `sefaria-connection-select`.
 * @fires sefaria-reader-connections-preview-request - Requests connection previews. The element loads them unless a listener cancels the event. Call `preventDefault()` to stop the Reader from loading previews.
 * @eventDetail sefaria-reader-connections-preview-request - `originEntryId`
 * @fires sefaria-reader-error - Reports a failed text or connections load. See [error event details](/help/troubleshoot-a-page.md#error-event-details).
 * @eventDetail sefaria-reader-error - SefariaComponentErrorDetail
 * @slot toolbar-actions - Host-owned actions placed after the Reader's built-in toolbar controls.
 * @csspart toolbar - Container for compact pane and host action controls.
 * @csspart history - Back and retained-history controls.
 * @csspart source-pane - Scrollable source-text pane.
 * @csspart connections-pane - Scrollable connections pane.
 */
export class SefariaReader extends SefariaElement {
  /** Lit property metadata for host-supplied rendering and interaction state. */
  static override properties = {
    sref: { type: String, useDefault: true },
    source: { attribute: false },
    translationLanguage: {
      type: String,
      attribute: "translation-language",
      converter: optionalStringConverter,
    },
    translationFallback: {
      type: String,
      attribute: "translation-fallback",
      reflect: true,
      useDefault: true,
    },
    primaryVersionTitle: {
      type: String,
      attribute: "primary-version-title",
      converter: optionalStringConverter,
    },
    translationVersionTitle: {
      type: String,
      attribute: "translation-version-title",
      converter: optionalStringConverter,
    },
    hideAttributions: { type: Boolean, attribute: "hide-attributions" },
    activePane: {
      type: String,
      attribute: "active-pane",
      useDefault: true,
    },
    chatExport: { type: Boolean, attribute: "chat-export" },
    contentLanguage: {
      type: String,
      attribute: "content-language",
      useDefault: true,
    },
    layout: { type: String, useDefault: true },
    sideOrder: {
      type: String,
      attribute: "side-order",
      useDefault: true,
    },
    showConnectionPreviews: {
      type: Boolean,
      attribute: "show-connection-previews",
    },
    vocalizationMode: {
      type: String,
      attribute: "vocalization-mode",
      useDefault: true,
    },
  };

  /** Responsive reader composition and accessible navigation styles. */
  static override styles = [
    ...SefariaElement.styles,
    css`
      :host {
        position: relative;
        container-type: inline-size;
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        min-width: 0;
        max-width: 100%;
        overflow: hidden;
        border: 1px solid var(--_sefaria-border);
        border-radius: var(--_sefaria-panel-radius);
        box-shadow: 0 0.75rem 2rem rgb(0 0 0 / 8%);
      }

      button {
        max-width: 100%;
        border: 1px solid var(--_sefaria-border);
        border-radius: 999px;
        padding: 0.5rem 0.8rem;
        color: inherit;
        background: var(--_sefaria-surface);
        font-family: var(--_sefaria-font-label-english);
        font-size: 0.9rem;
        font-weight: 600;
        cursor: pointer;
      }

      button:hover:not(:disabled) {
        border-color: var(--_sefaria-accent);
        color: var(--_sefaria-accent);
      }

      button:focus-visible,
      [data-current-heading="true"]:focus-visible {
        outline: 2px solid var(--_sefaria-accent);
        outline-offset: 2px;
      }

      button:disabled {
        cursor: default;
        opacity: 0.5;
      }

      .reader-header {
        display: grid;
        gap: 0.75rem;
        padding: 1rem 1.25rem;
        border-block-end: 1px solid var(--_sefaria-border);
        background: var(--_sefaria-surface-muted);
      }

      .history-row,
      .actions,
      .pane-switch {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
      }

      .history-row ol {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.35rem;
        min-width: 0;
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .history-row li {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        min-width: 0;
      }

      .history-row li:not(:last-child)::after {
        content: "›";
        color: var(--_sefaria-fg-muted);
      }

      .back {
        color: var(--_sefaria-accent);
      }

      .crumb {
        border: 0;
        padding-inline: 0.25rem;
        color: var(--_sefaria-link);
        background: transparent;
        font-family: var(--_sefaria-font-english);
        font-size: 1rem;
        font-weight: 700;
        line-height: 1.3;
        overflow-wrap: anywhere;
      }

      .crumb:hover:not(:disabled) {
        text-decoration: underline;
      }

      .current-crumb {
        color: var(--_sefaria-fg);
        font-family: var(--_sefaria-font-english);
        font-size: 1rem;
        font-weight: 700;
        line-height: 1.3;
      }

      [data-current-heading="true"] {
        margin: 0;
        font-size: 1.25rem;
        line-height: 1.3;
      }

      .history-boundary {
        margin: 0;
        color: var(--_sefaria-fg-muted);
        font-size: 0.875rem;
      }

      .root-loading {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        width: fit-content;
        margin: 0;
        color: var(--_sefaria-accent);
        font-family: var(--_sefaria-font-label-english);
        font-size: 0.9rem;
        font-weight: 700;
      }

      .root-loading[hidden] {
        display: none;
      }

      .root-loading::before {
        width: 0.8rem;
        height: 0.8rem;
        border: 2px solid
          color-mix(in srgb, var(--_sefaria-accent) 25%, transparent);
        border-block-start-color: var(--_sefaria-accent);
        border-radius: 50%;
        content: "";
        animation: reader-root-loading 0.8s linear infinite;
      }

      .initial-loading {
        display: grid;
        min-height: 14rem;
        place-items: center;
        padding: 2rem;
        background: var(--_sefaria-surface-muted);
      }

      .root-loading[data-initial="true"] {
        position: absolute;
        z-index: 1;
        inset: 0;
        justify-self: center;
        pointer-events: none;
      }

      .actions {
        justify-content: space-between;
      }

      .chat-export {
        border-color: var(--_sefaria-accent);
        color: var(--_sefaria-surface);
        background: var(--_sefaria-accent);
      }

      .chat-export:hover:not(:disabled) {
        color: var(--_sefaria-surface);
        filter: brightness(0.92);
      }

      .pane-switch {
        display: none;
        width: fit-content;
        padding: 0.2rem;
        border: 1px solid var(--_sefaria-border);
        border-radius: 999px;
        background: var(--_sefaria-surface);
      }

      .pane-switch button {
        border: 0;
        background: transparent;
      }

      .pane-switch button[aria-pressed="true"] {
        color: var(--_sefaria-surface);
        background: var(--_sefaria-accent);
      }

      .panes {
        display: grid;
        grid-template-columns: minmax(0, 68fr) minmax(13rem, 32fr);
        align-items: stretch;
        min-width: 0;
        min-height: 0;
        overflow: hidden;
        padding: 0;
        background: var(--_sefaria-surface);
      }

      .pane {
        min-width: 0;
        min-height: 0;
        overflow-y: auto;
        scrollbar-width: thin;
        padding: 1rem;
      }

      .pane[data-pane="connections"] {
        border-inline-start: 1px solid var(--_sefaria-border);
        background: var(--_sefaria-surface-muted);
      }

      sefaria-source-card {
        --_sefaria-source-card-header-display: none;

        display: block;
        padding: 0;
        border: 0;
        border-radius: 0;
      }

      .unavailable {
        min-height: 8rem;
        margin: 0;
        padding: 1rem;
        border: 1px dashed var(--_sefaria-border);
        border-radius: 0.75rem;
        color: var(--_sefaria-fg-muted);
      }

      @keyframes reader-root-loading {
        to {
          transform: rotate(1turn);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .root-loading::before {
          animation: none;
        }
      }

      @container (max-width: 40rem) {
        .actions {
          align-items: stretch;
        }

        .pane-switch {
          display: flex;
        }

        .panes {
          display: block;
          overflow-y: auto;
        }

        .pane[data-pane="connections"] {
          border-inline-start: 0;
        }

        .pane {
          overflow-y: visible;
        }

        .pane[data-active="false"] {
          display: none;
        }
      }
    `,
  ];

  /** The reference the Reader starts from. Navigating inside the Reader doesn't change it. */
  declare sref: string;
  /** Where this element gets its data, instead of the shared data source. */
  declare source: SefariaDataSource | undefined;
  /** Preferred translation language, for the starting text and texts you navigate to. */
  declare translationLanguage: string | undefined;
  /** What happens when the preferred translation language is missing: `default` loads Sefaria's default translation, `none` shows a status such as "No french text.". */
  declare translationFallback: "default" | "none";
  /** Exact title of the primary edition for the starting reference. */
  declare primaryVersionTitle: string | undefined;
  /** Exact title of the translation edition for the starting reference. */
  declare translationVersionTitle: string | undefined;
  /** Hides the edition attribution on the source card. */
  declare hideAttributions: boolean;
  /** Which pane the compact layout shows: `source` or `connections`. */
  declare activePane: ReaderPane;
  /** Shows a button that sends the selected reference to your page's chat, when one is selected. */
  declare chatExport: boolean;
  /** Which text the source card shows: `primary`, `translation` or `both`. */
  declare contentLanguage: BilingualPairContentLanguage;
  /** How the source card arranges its two texts: `auto`, `stacked` or `side-by-side`. */
  declare layout: BilingualPairLayout;
  /** Which text comes first side by side: `primary-first` or `translation-first`. */
  declare sideOrder: BilingualPairSideOrder;
  /** Whether connection previews are shown. */
  declare showConnectionPreviews: boolean;
  /** How much Hebrew vowel and cantillation marking to keep. `none` removes both. */
  declare vocalizationMode: VocalizationMode;

  #controller: ReaderController | undefined;
  #unbind: (() => void) | undefined;
  #errorUnsubscribe: (() => void) | undefined;
  #initial:
    | {
        readonly id: number;
        readonly controller: AbortController;
        readonly presentation: ReaderPresentationPatch;
        readonly sourceProgress: ReaderSourceProgress;
      }
    | undefined;
  #rootPresentation: ReaderPresentationPatch | undefined;
  #nextOperationId = 1;
  #requestedRoot = "";
  #committedRoot: { sref: string; entryId: string } | undefined;
  #matchesRequestInputs: (() => boolean) | undefined;
  #sourceOverride: SefariaDataSource | undefined;
  #suspension: ReaderControllerSuspension | undefined;
  #resumeInitial = false;
  #interruptedSourceProgress: ReaderSourceProgress | undefined;
  #declarativeActive = false;
  #failure: ReaderFailure | undefined;
  #retainedConnections:
    | {
        readonly sref: string;
        readonly viewModel: ConnectionsViewModel;
      }
    | undefined;
  #rootLoading = false;
  #renderedEntryId: string | undefined;

  constructor() {
    super();
    this.sref = "";
    this.source = undefined;
    this.translationLanguage = undefined;
    this.translationFallback = "default";
    this.primaryVersionTitle = undefined;
    this.translationVersionTitle = undefined;
    this.hideAttributions = false;
    this.activePane = "source";
    this.chatExport = false;
    this.contentLanguage = "both";
    this.layout = "auto";
    this.sideOrder = "primary-first";
    this.showConnectionPreviews = true;
    this.vocalizationMode = "taamim_and_nikkud";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    queueMicrotask(() => {
      if (!this.isConnected) return;
      if (!this.#matchesRequestInputs?.()) {
        this.#reconcile();
        return;
      }
      if (this.#suspension !== undefined && this.#controller !== undefined) {
        const suspension = this.#suspension;
        this.#suspension = undefined;
        this.#resumeInitial = false;
        void this.#resume(suspension);
        return;
      }
      if (this.#resumeInitial) {
        this.#resumeInitial = false;
        this.#reconcile(true);
        return;
      }
    });
  }

  override disconnectedCallback(): void {
    if (this.#initial !== undefined) {
      this.#interruptedSourceProgress = this.#initial.sourceProgress;
      this.#initial.controller.abort(
        new DOMException("Reader disconnected.", "AbortError"),
      );
      this.#initial = undefined;
      this.#resumeInitial = this.#controller === undefined;
    }
    if (this.#controller !== undefined) {
      this.#suspension = this.#controller.suspend();
    }
    super.disconnectedCallback();
  }

  /** Loading state: `"empty"`, `"loading"`, `"ready"` or `"error"`. */
  get status(): SefariaElementStatus {
    const preparedStatus = getPreparedStatus(this);
    if (preparedStatus !== undefined) return preparedStatus;
    if (this.#failure !== undefined) return "error";
    if (this.#rootLoading) return "loading";
    const viewModel = this.#viewModel;
    return viewModel === undefined ||
      viewModel.source?.viewModel.state === "empty"
      ? "empty"
      : "ready";
  }

  /** The ID of the current visible history entry, when there is one. */
  get currentEntryId(): string | undefined {
    return this.#visibleViewModel?.currentEntryId;
  }

  /** The selected reference, when there is one. */
  get selectedRef(): string | undefined {
    return this.#visibleViewModel?.selectedTarget?.ref;
  }

  /** Whether the starting text is still loading. */
  get rootLoading(): boolean {
    return this.#rootLoading;
  }

  /** The error message, when the latest action failed. */
  get readerError(): string | undefined {
    return this.#failure?.developerMessage;
  }

  /** Whether Back can return to an earlier entry. */
  get canGoBack(): boolean {
    return this.#visibleViewModel?.canGoBack ?? false;
  }

  /** Whether older history entries were dropped to stay within the history limit. */
  get historyTruncated(): boolean {
    return this.#visibleViewModel?.historyTruncated ?? false;
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (this.isConnected && !this.#matchesRequestInputs?.()) {
      this.#reconcile();
      return;
    }
    if (
      changed.has("contentLanguage") ||
      changed.has("layout") ||
      changed.has("sideOrder") ||
      changed.has("showConnectionPreviews") ||
      changed.has("vocalizationMode")
    ) {
      this.#synchronizePresentation();
    }
  }

  protected override render(): TemplateResult | typeof nothing {
    assertVocalizationMode(this.vocalizationMode);
    const viewModel = this.#visibleViewModel;
    const message = this.#failure?.visitorMessage;
    const rootLoading =
      this.#rootLoading || getPreparedStatus(this) === "loading";
    if (viewModel === undefined) {
      return html`
        ${
          message === undefined
            ? nothing
            : html`<p class="unavailable" role="alert">${message}</p>`
        }
        <p
          class="root-loading"
          data-initial="true"
          role="status"
          aria-live="polite"
          ?hidden=${!rootLoading}
        >
          ${rootLoading ? "Opening Reader..." : nothing}
        </p>
        ${
          rootLoading
            ? html`<div
                class="initial-loading"
                role="region"
                aria-label="Reader content"
                aria-busy="true"
              ></div>`
            : nothing
        }
      `;
    }
    const activePane = this.#effectivePane(viewModel);
    const ancestors = viewModel.breadcrumbs.filter(
      (breadcrumb) => !breadcrumb.current,
    );
    return html`
      <header class="reader-header">
        <div class="history-row" part="history">
          <button
            class="back"
            data-action="back"
            type="button"
            ?disabled=${!viewModel.canGoBack}
            @click=${this.#back}
          >
            Back
          </button>
          <nav aria-label="Reader history" ?hidden=${ancestors.length === 0}>
            <ol>
              ${ancestors.map(
                (breadcrumb) =>
                  html`<li>
                    <button
                      class="crumb"
                      type="button"
                      @click=${() => this.#activate(breadcrumb.entryId)}
                    >
                      ${breadcrumb.label}
                    </button>
                  </li>`,
              )}
            </ol>
          </nav>
        </div>
        ${
          viewModel.historyTruncated
            ? html`<p class="history-boundary" role="status">
                Earlier reader history is no longer retained.
              </p>`
            : nothing
        }
        <h2 data-current-heading="true" tabindex="-1" aria-current="page">
          ${viewModel.label}
        </h2>
        <p
          class="root-loading"
          role="status"
          aria-live="polite"
          ?hidden=${!rootLoading}
        >
          ${rootLoading ? "Opening a new Reader location..." : nothing}
        </p>
        ${
          message === undefined
            ? nothing
            : html`<p class="unavailable" role="alert">${message}</p>`
        }
        <div class="actions" part="toolbar">
          <div class="pane-switch" role="group" aria-label="Reader panes">
            <button
              type="button"
              aria-pressed=${activePane === "source"}
              ?disabled=${viewModel.source === undefined}
              @click=${() => this.#pane("source")}
            >
              Text
            </button>
            <button
              type="button"
              aria-pressed=${activePane === "connections"}
              ?disabled=${viewModel.connections === undefined}
              @click=${() => this.#pane("connections")}
            >
              Connections
            </button>
          </div>
          ${
            this.chatExport && viewModel.selectedTarget !== undefined
              ? html`<button
                  class="chat-export"
                  type="button"
                  @click=${() => this.#chatExport(viewModel.selectedTarget!.ref)}
                >
                  Send ${viewModel.selectedTarget.ref} to chat
                </button>`
              : nothing
          }
          <slot name="toolbar-actions"></slot>
        </div>
      </header>
      <div class="panes" aria-busy=${String(rootLoading)}>
        <section
          class="pane"
          part="source-pane"
          data-pane="source"
          data-active=${activePane === "source"}
          aria-label="Source text"
        >
          ${this.#source(viewModel)}
        </section>
        <section
          class="pane"
          part="connections-pane"
          data-pane="connections"
          data-active=${activePane === "connections"}
          aria-label="Connections"
        >
          ${this.#connections(viewModel)}
        </section>
      </div>
    `;
  }

  protected override updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    const currentEntryId = this.#viewModel?.currentEntryId;
    if (
      this.#renderedEntryId !== undefined &&
      currentEntryId !== undefined &&
      this.#renderedEntryId !== currentEntryId
    ) {
      requestAnimationFrame(() => {
        const heading = this.shadowRoot?.querySelector<HTMLElement>(
          '[data-current-heading="true"]',
        );
        heading?.focus();
        heading?.scrollIntoView({ block: "nearest" });
      });
    }
    this.#renderedEntryId = currentEntryId;
  }

  #reconcile(resumeInterrupted = false): void {
    if (!this.isConnected) return;
    if (!resumeInterrupted) {
      if (this.#matchesRequestInputs?.()) return;
      this.#suspension = undefined;
      this.#resumeInitial = false;
      this.#interruptedSourceProgress = undefined;
    }
    const requestedRoot = this.sref.trim();
    const matchesSelection = captureLoadInputs(this, [
      "source",
      "translationLanguage",
      "translationFallback",
      "primaryVersionTitle",
      "translationVersionTitle",
    ]);
    this.#matchesRequestInputs = () =>
      this.sref.trim() === requestedRoot && matchesSelection();
    if (requestedRoot.length === 0) {
      if (this.#declarativeActive) this.#clearDeclarativeState();
      return;
    }
    let sourceRequest: SourceCardRequest;
    try {
      sourceRequest = this.#sourceRequest(requestedRoot);
    } catch (error) {
      const initial = this.#initial;
      this.#initial = undefined;
      initial?.controller.abort(
        new DOMException("Reader selection is invalid.", "AbortError"),
      );
      this.#controller?.suspend();
      this.#suspension = undefined;
      this.#resumeInitial = false;
      this.#interruptedSourceProgress = undefined;
      this.#rootPresentation = undefined;
      this.#setRootLoading(false);
      this.#publishError(error, requestedRoot);
      return;
    }
    this.#declarativeActive = true;
    this.#setFailure(undefined);
    this.#requestedRoot = requestedRoot;
    const source = resolveSefariaDataSource(this.source);
    if (source.kind === "disabled") {
      this.#clearDeclarativeState();
      this.#declarativeActive = true;
      this.#requestedRoot = requestedRoot;
      this.#publishError(
        new Error("Sefaria data loading is disabled."),
        requestedRoot,
      );
      return;
    }

    if (
      this.#controller !== undefined &&
      this.#sourceOverride === this.source
    ) {
      void this.#replaceRoot(requestedRoot);
      return;
    }

    this.#initial?.controller.abort();
    this.#disposeController();
    this.#sourceOverride = this.source;
    const dataSource =
      source.kind === "client"
        ? createSefariaReaderRecordLoader(source.client)
        : createCustomReaderRecordLoader(source.loader);
    const active = {
      id: this.#nextOperationId++,
      controller: new AbortController(),
      presentation: { ...this.#presentation() },
      sourceProgress: this.#interruptedSourceProgress ?? {
        target: { fallback: false },
        context: { fallback: false },
      },
    };
    this.#interruptedSourceProgress = undefined;
    this.#initial = active;
    this.#setRootLoading(true);
    void loadReaderControllerProgressively(
      sourceRequest,
      dataSource,
      (controller) => {
        if (this.#initial !== active || !this.#continueLoad()) {
          active.controller.abort();
          controller.dispose();
          return;
        }
        this.#committedRoot = {
          sref: requestedRoot,
          entryId: controller.snapshot.reader.currentEntryId,
        };
        this.#attachController(controller);
      },
      {
        signal: active.controller.signal,
        presentation: active.presentation,
        sourceProgress: active.sourceProgress,
        diagnostics: {
          continueLoad: () => this.#continueLoad(),
          failed: (detail, phase) => {
            if (this.#continueLoad()) this.#publishLoadFailure(detail, phase);
          },
          ignoredKey: () => {
            if (this.#continueLoad()) warnIgnoredKey(this.ownerDocument);
          },
          rootCommitted: (sref, entryId) => {
            this.#committedRoot = { sref, entryId };
          },
        },
      },
      true,
    )
      .then(() => {
        if (this.#initial === active) this.#initial = undefined;
      })
      .catch(async (error: unknown) => {
        const signal = active.controller.signal;
        if (this.#initial !== active || signal.aborted || !this.#continueLoad())
          return;
        const detail = await componentLoadErrorDetail(
          readerLoadCause(error),
          requestedRoot,
          signal,
          active.sourceProgress.received,
        );
        if (this.#initial !== active || signal.aborted || !this.#continueLoad())
          return;
        this.#initial = undefined;
        this.#setRootLoading(false);
        this.#publishLoadFailure(detail, "root");
      });
  }

  async #replaceRoot(sref: string): Promise<void> {
    const controller = this.#controller;
    if (controller === undefined) return;
    const presentation = { ...this.#presentation() };
    this.#rootPresentation = presentation;
    try {
      await controller.replaceRoot(this.#sourceRequest(sref), { presentation });
    } catch (error) {
      if (
        this.#controller === controller &&
        this.#rootPresentation === presentation &&
        this.#continueLoad()
      ) {
        this.#publishError(error, sref);
      }
    } finally {
      if (this.#rootPresentation === presentation) {
        this.#rootPresentation = undefined;
      }
    }
  }

  #sourceRequest(tref: string): SourceCardRequest {
    const request: SourceCardRequest = {
      tref,
      ...(this.translationLanguage === undefined
        ? {}
        : {
            translationLanguage: normalizeTranslationLanguage(
              this.translationLanguage,
            ),
          }),
      translationFallback: normalizeTranslationFallback(
        this.translationFallback,
      ),
      ...(this.primaryVersionTitle === undefined
        ? {}
        : { primary: { versionTitle: this.primaryVersionTitle } }),
      ...(this.translationVersionTitle === undefined
        ? {}
        : { translation: { versionTitle: this.translationVersionTitle } }),
    };
    serializeSourceCardSelectors(request);
    return request;
  }

  async #resume(suspension: ReaderControllerSuspension): Promise<void> {
    const controller = this.#controller;
    if (controller === undefined || !this.isConnected) return;
    const requestedRoot = this.#requestedRoot;
    try {
      await controller.resume(suspension);
    } catch (error) {
      if (
        this.#controller === controller &&
        this.#requestedRoot === requestedRoot &&
        this.#continueLoad()
      ) {
        this.#publishError(error, requestedRoot);
      }
    }
  }

  #attachController(controller: ReaderController): void {
    if (this.#controller === controller) return;
    this.#disposeController();
    this.#controller = controller;
    this.#unbind = bindReaderController(this, controller);
    let entryId: string | undefined;
    this.#errorUnsubscribe = controller.subscribe((snapshot) => {
      const { currentEntryId, selectedTarget, connections } = snapshot.reader;
      if (
        entryId !== currentEntryId ||
        snapshot.task.state === "loading-source" ||
        snapshot.task.state === "loading-connections" ||
        this.#failure?.kind === "action"
      ) {
        this.#setFailure(undefined);
      }
      entryId = currentEntryId;
      if (this.#retainedConnections?.sref !== selectedTarget?.ref) {
        this.#retainedConnections = undefined;
      }
      if (
        selectedTarget !== undefined &&
        connections?.state === "component" &&
        (connections.viewModel.state === "data" ||
          connections.viewModel.state === "empty")
      ) {
        this.#retainedConnections = {
          sref: selectedTarget.ref,
          viewModel: connections.viewModel,
        };
      }
      // When a load failed, the controller calls `failed` next, which replaces this with the load's details.
      if (this.#failure === undefined && snapshot.task.state === "error") {
        this.#setFailure({
          kind: "action",
          visitorMessage: GENERAL_LOAD_MESSAGE,
          developerMessage: snapshot.task.message,
        });
      }
      this.#setRootLoading(snapshot.task.state === "loading-source");
    });
  }

  #presentation() {
    return {
      contentLanguage: this.contentLanguage,
      layout: this.layout,
      sideOrder: this.sideOrder,
      showConnectionPreviews: this.showConnectionPreviews,
      vocalizationMode: this.vocalizationMode,
    } as const;
  }

  #synchronizePresentation(): void {
    const next = this.#presentation();
    if (this.#initial !== undefined) {
      Object.assign(this.#initial.presentation, next);
    }
    if (this.#rootPresentation !== undefined) {
      Object.assign(this.#rootPresentation, next);
    }
    const controller = this.#controller;
    const currentEntryId = controller?.snapshot.reader.currentEntryId;
    if (controller === undefined || currentEntryId === undefined) return;
    const current = controller.snapshot.presentation;
    if (
      current.contentLanguage === next.contentLanguage &&
      current.layout === next.layout &&
      current.sideOrder === next.sideOrder &&
      current.showConnectionPreviews === next.showConnectionPreviews &&
      current.vocalizationMode === next.vocalizationMode
    ) {
      return;
    }
    controller.setPresentation({
      originEntryId: currentEntryId,
      patch: next,
    });
  }

  #clearDeclarativeState(): void {
    this.#initial?.controller.abort(
      new DOMException("Reader inputs were cleared.", "AbortError"),
    );
    this.#initial = undefined;
    this.#disposeController();
    this.#requestedRoot = "";
    this.#committedRoot = undefined;
    this.#retainedConnections = undefined;
    this.#sourceOverride = undefined;
    this.#suspension = undefined;
    this.#resumeInitial = false;
    this.#rootPresentation = undefined;
    this.#declarativeActive = false;
    this.#setFailure(undefined);
    this.#setRootLoading(false);
    setPreparedState(this, undefined);
  }

  #disposeController(): void {
    this.#errorUnsubscribe?.();
    this.#errorUnsubscribe = undefined;
    this.#unbind?.();
    this.#unbind = undefined;
    this.#controller?.dispose();
    this.#controller = undefined;
  }

  #publishError(error: unknown, sref: string): void {
    this.#publishLoadFailure({ error, sref }, "root");
  }

  #continueLoad(): boolean {
    if (!this.isConnected) return false;
    if (this.#matchesRequestInputs?.()) return true;
    this.#abandonStaleLoad();
    return false;
  }

  /** Forces a new load, even if the host restores the abandoned inputs before Lit updates. */
  #abandonStaleLoad(): void {
    this.#matchesRequestInputs = undefined;
    this.requestUpdate();
  }

  get #visibleViewModel(): ReaderViewModel | undefined {
    return this.#failure?.kind === "load" && this.#failure.hidesPassage
      ? undefined
      : this.#viewModel;
  }

  #publishLoadFailure(
    detail: SefariaComponentErrorDetail,
    phase: ReaderLoadPhase,
  ): void {
    const message = componentLoadMessage(detail);
    const committed = this.#committedRoot;
    this.#setFailure({
      kind: "load",
      phase,
      visitorMessage:
        phase === "navigation" ? `${detail.sref}: ${message}` : message,
      developerMessage:
        detail.error instanceof Error ? detail.error.message : message,
      hidesPassage:
        phase === "root" &&
        (committed?.sref !== detail.sref ||
          committed.entryId !== this.#viewModel?.currentEntryId),
    });
    this.dispatchEvent(
      new CustomEvent("sefaria-reader-error", {
        bubbles: true,
        composed: true,
        detail,
      }),
    );
  }

  #source(viewModel: ReaderViewModel): TemplateResult {
    const source = viewModel.source;
    if (source === undefined) {
      return html`<p class="unavailable" role="status">
        Source text is not available for this entry.
      </p>`;
    }
    return html`<sefaria-source-card
      ${prepared(source.viewModel)}
      ${connectionSelectionLabels()}
      .selectedPosition=${source.selectedPosition}
      .contentLanguage=${this.contentLanguage}
      .layout=${this.layout}
      .sideOrder=${this.sideOrder}
      .vocalizationMode=${this.vocalizationMode}
      .showAddressLabels=${true}
      ?hide-attributions=${this.hideAttributions}
      ?selectable=${source.viewModel.state === "data"}
      @sefaria-source-select=${this.#sourceSelect}
    ></sefaria-source-card>`;
  }

  #connections(viewModel: ReaderViewModel): TemplateResult | typeof nothing {
    const connections = viewModel.connections;
    if (connections === undefined) {
      return html`<p class="unavailable" role="status">
        Connections are not available for this entry.
      </p>`;
    }
    if (connections.state === "unavailable") {
      if (
        connections.reason === "failed" &&
        this.#failure?.kind === "load" &&
        this.#failure.phase === "connections"
      ) {
        const retained = this.#retainedConnections;
        return retained === undefined
          ? nothing
          : html`<sefaria-connections-panel
              ${prepared(retained.viewModel)}
              ${readOnlyConnections()}
              .showPreviews=${this.showConnectionPreviews}
              .vocalizationMode=${this.vocalizationMode}
            ></sefaria-connections-panel>`;
      }
      return html`<p
        class="unavailable"
        role=${connections.reason === "failed" ? "alert" : "status"}
      >
        ${connections.message}
      </p>`;
    }
    return html`<sefaria-connections-panel
      ${prepared(connections.viewModel)}
      .showPreviews=${this.showConnectionPreviews}
      .vocalizationMode=${this.vocalizationMode}
      @sefaria-connections-category-change=${this.#category}
      @sefaria-connections-page-change=${this.#page}
      @sefaria-connection-select=${this.#connection}
      @sefaria-connections-preview-request=${this.#previews}
    ></sefaria-connections-panel>`;
  }

  #effectivePane(viewModel: ReaderViewModel): ReaderPane {
    if (viewModel.source === undefined && viewModel.connections !== undefined) {
      return "connections";
    }
    if (viewModel.connections === undefined && viewModel.source !== undefined) {
      return "source";
    }
    return this.activePane === "connections" ? "connections" : "source";
  }

  #back(): void {
    this.#emit("sefaria-reader-back", {});
  }

  #activate(entryId: string): void {
    const label = this.#viewModel?.breadcrumbs.find(
      (breadcrumb) => breadcrumb.entryId === entryId,
    )?.label;
    this.#emit("sefaria-reader-history-activate", { entryId, label });
  }

  #pane(pane: ReaderPane): void {
    this.#emit("sefaria-reader-pane-change", { pane });
  }

  #chatExport(targetRef: string): void {
    this.#emit("sefaria-reader-chat-export", { targetRef });
  }

  #sourceSelect(event: CustomEvent<SourceSelectDetail>): void {
    event.stopPropagation();
    this.#emit("sefaria-reader-source-select", event.detail);
  }

  #category(event: CustomEvent<ConnectionsCategoryDetail>): void {
    event.stopPropagation();
    this.#emit("sefaria-reader-connections-category-change", event.detail);
  }

  #page(event: CustomEvent<ConnectionsPageDetail>): void {
    event.stopPropagation();
    this.#emit("sefaria-reader-connections-page-change", event.detail);
  }

  #connection(event: CustomEvent<ConnectionSelectDetail>): void {
    event.stopPropagation();
    this.#emit("sefaria-reader-connection-select", event.detail);
  }

  #previews(event: CustomEvent): void {
    event.stopPropagation();
    this.#emit("sefaria-reader-connections-preview-request", {});
  }

  #emit(name: string, detail: object): void {
    const originEntryId = this.#viewModel?.currentEntryId;
    if (originEntryId === undefined) return;
    this.dispatchEvent(
      new CustomEvent(name, {
        detail: { originEntryId, ...detail },
        bubbles: true,
        composed: true,
        cancelable: true,
      }),
    );
  }

  get #viewModel(): ReaderViewModel | undefined {
    return getPreparedState<ReaderViewModel>(this);
  }

  #setFailure(failure: ReaderFailure | undefined): void {
    if (this.#failure === failure) return;
    this.#failure = failure;
    this.requestUpdate();
  }

  #setRootLoading(loading: boolean): void {
    if (this.#rootLoading === loading) return;
    this.#rootLoading = loading;
    this.toggleAttribute("root-loading", loading);
    this.requestUpdate();
  }
}

if (!customElements.get("sefaria-reader")) {
  customElements.define("sefaria-reader", SefariaReader);
}

declare global {
  interface HTMLElementTagNameMap {
    "sefaria-reader": SefariaReader;
  }
}
