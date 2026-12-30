import type { CoreLinkResponse } from "@sefaria/api-client";
import { css, html, nothing, type PropertyValues } from "lit";
import { repeat } from "lit/directives/repeat.js";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import type { VocalizationMode } from "@sefaria/text-transform";
import type { SefariaDataSource } from "./data-source.js";
import { resolveSefariaDataSource } from "./data-source-state.js";
import { optionalStringConverter } from "./attribute-converters.js";
import { acquireConnectionsResponse } from "./connections-request.js";
import {
  ComponentResponseError,
  captureLoadInputs,
  componentLoadErrorDetail,
  componentLoadMessage,
  warnIgnoredKey,
  type ComponentLoadResponse,
} from "./load-errors.js";
import {
  getPreparedState,
  setPreparedState,
  usesReadOnlyConnections,
} from "./prepared-state.js";
import {
  SefariaElement,
  type SefariaElementStatus,
} from "./sefaria-element.js";
import type {
  ConnectionEntry,
  ConnectionsRequest,
  ConnectionsViewModel,
} from "./connections-panel.js";
import {
  createConnectionsViewModel,
  validateConnectionsProjection,
} from "./connections-panel.js";
import {
  assertVocalizationMode,
  deriveSafeHtmlDisplay,
} from "./vocalization-display.js";

const loadInputs = ["sref", "source", "withText"] as const;

interface ConnectionsCapture {
  readonly payload: CoreLinkResponse;
  readonly request: ConnectionsRequest;
  readonly ignoredKey: boolean;
}

/**
 * Lists the commentaries and other texts that Sefaria connects to a reference. It groups them by category.
 *
 * @empty The element shows its empty state when no text connections remain after the element leaves out sheet links. A response with only sheets is empty too. The message is `No text connections were returned.`
 * @fires sefaria-connections-category-change - Asks to show a different connection category. Call `preventDefault()` to stop the panel from switching to that category and returning to the first page.
 * @eventDetail sefaria-connections-category-change - `category` is the chosen category's ID, or `null` for all categories.
 * @fires sefaria-connections-preview-request - Requests connection previews. The element loads them unless a listener cancels the event. Call `preventDefault()` to stop the panel from loading previews itself. If you don't call it, a panel that loads from `sref` requests the connections again with their text.
 * @eventDetail sefaria-connections-preview-request - No fields.
 * @fires sefaria-connections-page-change - Asks to show a different page of connections. Call `preventDefault()` to stop the panel from changing page.
 * @eventDetail sefaria-connections-page-change - `page` is the zero-based page number.
 * @fires sefaria-connection-select - Reports that a reader selected one connected reference. Call `preventDefault()` to do nothing. The panel has no default action for this event.
 * @eventDetail sefaria-connection-select - `id` is the connection's ID. `targetRef` is the connected text's reference.
 * @fires sefaria-connections-panel-error - Reports a failure while loading or validating data from `sref`. See [error event details](/help/troubleshoot-a-page.md#error-event-details).
 * @eventDetail sefaria-connections-panel-error - SefariaComponentErrorDetail
 */
export class SefariaConnectionsPanel extends SefariaElement {
  /** Declarative data, request selection, and presentation properties. */
  static override properties = {
    sref: { type: String, useDefault: true },
    source: { attribute: false },
    withText: { type: Boolean, attribute: "with-text" },
    category: { type: String, converter: optionalStringConverter },
    page: { type: Number, useDefault: true },
    showPreviews: { type: Boolean, attribute: "show-previews" },
    vocalizationMode: {
      type: String,
      attribute: "vocalization-mode",
      useDefault: true,
    },
  };
  /** Responsive styles confined to the panel's shadow root. */
  static override styles = [
    ...SefariaElement.styles,
    css`
      :host {
        min-width: 0;
        max-width: 100%;
        overflow: hidden;
        border-radius: var(--_sefaria-panel-radius);
      }
      nav {
        display: flex;
        gap: 0.5rem;
        flex-wrap: wrap;
        margin-block: 0.5rem 1rem;
      }
      button {
        font: inherit;
        color: inherit;
        background: transparent;
        border: 1px solid var(--_sefaria-border);
        border-radius: var(--_sefaria-control-radius);
        padding: 0.4rem 0.6rem;
        cursor: pointer;
        max-width: 100%;
        overflow-wrap: anywhere;
      }
      button:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
      }
      button[aria-pressed="true"] {
        font-weight: bold;
        border-width: 2px;
      }
      button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      article {
        border-block-start: 1px solid var(--_sefaria-border);
        padding-block: 1rem;
        overflow-wrap: anywhere;
      }
      .open {
        display: flex;
        gap: 0.4rem;
        flex-wrap: wrap;
        text-align: start;
      }
      .english {
        font-family: var(--_sefaria-font-english);
      }
      .hebrew {
        font-family: var(--_sefaria-font-hebrew);
      }
      .preview {
        margin-block: 0.7rem;
      }
      .metadata {
        font-size: 0.8em;
        color: var(--_sefaria-fg-muted);
      }
      h3 {
        font-size: 1em;
        overflow-wrap: anywhere;
      }
    `,
  ];
  /** The Sefaria reference whose connections to load. */
  declare sref: string;
  /** Where this element gets its data, instead of the shared data source. */
  declare source: SefariaDataSource | undefined;
  /** Whether the links include the connected texts. */
  declare withText: boolean;
  /** Category of the loaded links to show. */
  declare category: string | undefined;
  /** Zero-based page of the loaded links to show. */
  declare page: number;
  /** Shows or hides the text previews already loaded, without fetching more. */
  declare showPreviews: boolean;
  /** How much Hebrew vowel and cantillation marking to keep in previews. `none` removes both. */
  declare vocalizationMode: VocalizationMode;

  #displayViewModel: ConnectionsViewModel | undefined;
  #displayMode: VocalizationMode | undefined;
  #displayHtml = new Map<string, string>();
  #capture: ConnectionsCapture | undefined;
  #active:
    | {
        readonly id: number;
        readonly controller: AbortController;
      }
    | undefined;
  #nextOperationId = 1;
  #declarativeActive = false;
  #resumeOnConnect = false;
  #ownedViewModel: ConnectionsViewModel | undefined;
  #loadAlert: string | undefined;

  constructor() {
    super();
    this.sref = "";
    this.source = undefined;
    this.withText = true;
    this.category = undefined;
    this.page = 0;
    this.showPreviews = true;
    this.vocalizationMode = "taamim_and_nikkud";
  }

  override connectedCallback(): void {
    super.connectedCallback();
    if (this.#resumeOnConnect) {
      queueMicrotask(() => {
        if (this.isConnected && this.#resumeOnConnect) {
          this.#resumeOnConnect = false;
          this.#reconcile();
        }
      });
    }
  }

  override disconnectedCallback(): void {
    if (this.#active !== undefined) {
      this.#active.controller.abort(
        new DOMException("Connections panel disconnected.", "AbortError"),
      );
      this.#active = undefined;
      this.#resumeOnConnect = true;
    }
    super.disconnectedCallback();
  }

  /** Loading state: `"empty"`, `"loading"`, `"ready"` or `"error"`. */
  get status(): SefariaElementStatus {
    return this.#loadAlert === undefined ? statusOf(this.#viewModel) : "error";
  }

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (loadInputs.some((key) => changed.has(key))) {
      this.#resumeOnConnect = false;
      this.#reconcile();
    } else if (changed.has("category") || changed.has("page")) {
      this.#reproject();
    }
  }

  protected override render() {
    assertVocalizationMode(this.vocalizationMode);
    const vm = this.#viewModel;
    if (!vm) return nothing;
    const readOnly = usesReadOnlyConnections(this);
    const alert =
      this.#loadAlert === undefined
        ? nothing
        : html`<p role="alert">${this.#loadAlert}</p>`;
    if (vm.state === "error")
      return html`${alert}
        <p role="alert">${vm.message}</p>`;
    if (vm.state !== "data")
      return html`${alert}
        <p role="status" aria-live="polite">${vm.message}</p>`;
    return html`
      ${alert}
      <h2>Connections for ${vm.reference}</h2>
      <nav aria-label="Connection categories">
        <button
          type="button"
          aria-pressed=${vm.category === null}
          ?disabled=${readOnly}
          @click=${() => this.#emit("sefaria-connections-category-change", { category: null })}
        >
          Overview
        </button>
        ${vm.categories.map(
          (category) =>
            html`<button
              type="button"
              aria-pressed=${vm.category === category.id}
              ?disabled=${readOnly}
              @click=${() => this.#emit("sefaria-connections-category-change", { category: category.id })}
            >
              ${category.id} (${category.count})
            </button>`,
        )}
      </nav>
      ${
        this.showPreviews && !vm.previewsIncluded
          ? html`<p>Preview text was not requested.</p>
              <button
                type="button"
                ?disabled=${readOnly}
                @click=${() => this.#emit("sefaria-connections-preview-request", {})}
              >
                Load previews
              </button>`
          : nothing
      }
      ${
        vm.category === null
          ? html`<p>${vm.total} text connections. Select a category.</p>`
          : html` <p role="status">
                Page ${vm.page + 1}: ${vm.entries.length} of ${vm.total}
                ${vm.category} connections
              </p>
              ${vm.entries.length === 0 ? html`<p>No entries on this page.</p>` : nothing}
              ${repeat(
                vm.entries,
                (entry) => entry.id,
                (entry) => this.#entry(entry),
              )}
              <nav aria-label="Connection pages">
                <button
                  type="button"
                  ?disabled=${readOnly || vm.page === 0}
                  @click=${() => this.#emit("sefaria-connections-page-change", { page: 0 })}
                >
                  First page
                </button>
                <button
                  type="button"
                  ?disabled=${readOnly || vm.page === 0}
                  @click=${() => this.#emit("sefaria-connections-page-change", { page: vm.page - 1 })}
                >
                  Previous
                </button>
                <button
                  type="button"
                  ?disabled=${readOnly || (vm.page + 1) * vm.pageSize >= vm.total}
                  @click=${() => this.#emit("sefaria-connections-page-change", { page: vm.page + 1 })}
                >
                  More
                </button>
              </nav>`
      }
    `;
  }

  #entry(entry: ConnectionEntry) {
    const preview = entry.preview;
    return html`<article>
      <h3>${entry.book}</h3>
      <button
        class="open"
        type="button"
        aria-label=${`Open ${entry.targetRef} in context`}
        ?disabled=${usesReadOnlyConnections(this)}
        @click=${() => this.#emit("sefaria-connection-select", { id: entry.id, targetRef: entry.targetRef })}
      >
        <span lang="en" dir="ltr">${entry.targetRef}</span
        ><span lang="he" dir="rtl">${entry.hebrewRef}</span>
      </button>
      ${
        !this.showPreviews
          ? nothing
          : preview.state === "available"
            ? html`
                ${preview.english ? html`<div class="preview english" lang="en" dir="ltr">${unsafeHTML(this.#safeHtml(preview.english.html))}</div>` : html`<p>No English text.</p>`}
                ${preview.hebrew ? html`<div class="preview hebrew" lang="he" dir="rtl">${unsafeHTML(this.#safeHtml(preview.hebrew.html))}</div>` : html`<p>No Hebrew text.</p>`}
                ${preview.english?.truncated || preview.hebrew?.truncated ? html`<p>Preview shortened. Open the connection to read more.</p>` : nothing}
                ${entry.editions.length ? html`<p class="metadata">Editions reported for this connection: ${entry.editions.join("; ")}</p>` : nothing}
                ${entry.licenses.length ? html`<p class="metadata">Licenses reported: ${entry.licenses.join("; ")}</p>` : nothing}
              `
            : html`<p>
                ${preview.state === "absent" ? "No preview text is available." : "Preview text was not requested."}
              </p>`
      }
    </article>`;
  }

  #safeHtml(html: string): string {
    if (
      this.#displayViewModel !== this.#viewModel ||
      this.#displayMode !== this.vocalizationMode
    ) {
      this.#displayViewModel = this.#viewModel;
      this.#displayMode = this.vocalizationMode;
      this.#displayHtml.clear();
    }
    const existing = this.#displayHtml.get(html);
    if (existing !== undefined) return existing;
    const displayed = deriveSafeHtmlDisplay(html, this.vocalizationMode);
    this.#displayHtml.set(html, displayed);
    return displayed;
  }

  #emit(name: string, detail: object): void {
    const event = new CustomEvent(name, {
      detail,
      bubbles: true,
      composed: true,
      cancelable: true,
    });
    const { source, withText: alreadyTried } = this;
    this.dispatchEvent(event);
    const capture = this.#capture;
    if (capture === undefined) return;
    queueMicrotask(() => {
      if (event.defaultPrevented || this.#capture !== capture) return;
      if (name === "sefaria-connections-category-change") {
        const category = (detail as { readonly category: string | null })
          .category;
        this.category = category ?? undefined;
        this.page = 0;
      } else if (name === "sefaria-connections-page-change") {
        this.page = (detail as { readonly page: number }).page;
      } else if (
        name === "sefaria-connections-preview-request" &&
        capture.request.withText === false
      ) {
        if (
          this.#active !== undefined ||
          capture.request.tref !== this.sref.trim() ||
          source !== this.source
        )
          return;
        // After a failed attempt withText is already true, so Lit would not see a change.
        if (alreadyTried && this.withText) this.#reconcile();
        else this.withText = true;
      }
    });
  }

  #reconcile(): void {
    if (!this.isConnected) {
      this.#resumeOnConnect = true;
      return;
    }

    const sref = this.sref.trim();
    if (sref.length === 0) {
      this.#cancelActive("Connections inputs were cleared.");
      this.#capture = undefined;
      if (this.#declarativeActive) this.#clear();
      this.#declarativeActive = false;
      return;
    }

    this.#declarativeActive = true;
    this.#startLoad({ tref: sref, withText: this.withText });
  }

  #startLoad(request: ConnectionsRequest): void {
    this.#cancelActive("Superseded connections load.");
    const active = {
      id: this.#nextOperationId++,
      controller: new AbortController(),
    };
    this.#active = active;
    this.#publish({
      state: "loading",
      message: `Loading connections for ${request.tref}.`,
    });
    void this.#load(request, active);
  }

  async #load(
    request: ConnectionsRequest,
    active: { readonly id: number; readonly controller: AbortController },
  ): Promise<void> {
    const signal = active.controller.signal;
    const matchesInputs = captureLoadInputs(this, loadInputs);
    const isCurrent = () =>
      this.#active === active &&
      this.isConnected &&
      !signal.aborted &&
      matchesInputs();
    let received: ComponentLoadResponse | undefined;
    try {
      const response = await acquireConnectionsResponse(
        resolveSefariaDataSource(this.source),
        request,
        signal,
      );
      received = response;
      if (!isCurrent()) return;
      if (response.status !== 200 || !Array.isArray(response.payload)) {
        throw new ComponentResponseError("api-error", response);
      }
      const capture = {
        payload: structuredClone(response.payload),
        request: Object.freeze({ ...request }),
        ignoredKey: response.keyStatus === "not_accepted",
      };
      const { viewModel, projectionError } = this.#projectCapture(capture);
      if (viewModel.state === "error") throw new Error(viewModel.message);
      if (!isCurrent()) return;
      this.#active = undefined;
      this.#capture = capture;
      this.#publishCapture(capture, projectionError ?? viewModel);
    } catch (error) {
      if (!isCurrent()) return;
      const detail = await componentLoadErrorDetail(
        error,
        request.tref,
        signal,
        received,
      );
      if (!isCurrent()) return;
      this.#active = undefined;
      this.#publishDataSourceFailure(
        request.tref,
        componentLoadMessage(detail),
      );
      this.dispatchEvent(
        new CustomEvent("sefaria-connections-panel-error", {
          bubbles: true,
          composed: true,
          detail,
        }),
      );
    }
  }

  #projectCapture(capture: ConnectionsCapture): {
    viewModel: ConnectionsViewModel;
    projectionError?: ConnectionsViewModel;
  } {
    const projection = {
      ...(this.category === undefined ? {} : { category: this.category }),
      page: this.page,
    };
    try {
      validateConnectionsProjection(projection);
    } catch (error) {
      return {
        viewModel: createConnectionsViewModel(capture.payload, capture.request),
        projectionError: {
          state: "error",
          errorKind: "projection",
          message:
            error instanceof Error
              ? error.message
              : "Connections could not be displayed.",
        },
      };
    }
    return {
      viewModel: createConnectionsViewModel(
        capture.payload,
        capture.request,
        projection,
      ),
    };
  }

  #reproject(): void {
    const capture = this.#capture;
    if (
      capture === undefined ||
      capture.request.tref !== this.sref.trim() ||
      this.#active !== undefined
    )
      return;
    const { viewModel, projectionError } = this.#projectCapture(capture);
    this.#publishCapture(
      capture,
      projectionError ?? viewModel,
      this.#loadAlert,
    );
  }

  #cancelActive(message: string): void {
    const active = this.#active;
    if (active === undefined) return;
    this.#active = undefined;
    active.controller.abort(new DOMException(message, "AbortError"));
  }

  get #viewModel(): ConnectionsViewModel | undefined {
    return getPreparedState<ConnectionsViewModel>(this);
  }

  #publish(
    viewModel: ConnectionsViewModel | undefined,
    loadAlert?: string,
  ): void {
    this.#loadAlert = loadAlert;
    this.#ownedViewModel = viewModel;
    setPreparedState(this, viewModel);
  }

  #publishCapture(
    capture: ConnectionsCapture,
    viewModel: ConnectionsViewModel,
    loadAlert?: string,
  ): void {
    this.#publish(viewModel, loadAlert);
    if (
      viewModel.state !== "error" &&
      loadAlert === undefined &&
      capture.ignoredKey
    )
      warnIgnoredKey(this.ownerDocument);
  }

  #clear(): void {
    this.#capture = undefined;
    if (this.#viewModel === this.#ownedViewModel) this.#publish(undefined);
    this.#ownedViewModel = undefined;
  }

  #publishDataSourceFailure(sref: string, message: string): void {
    if (this.#capture?.request.tref === sref) {
      const { viewModel, projectionError } = this.#projectCapture(
        this.#capture,
      );
      this.#publish(projectionError ?? viewModel, message);
    } else {
      this.#capture = undefined;
      this.#publish({ state: "error", errorKind: "load", message });
    }
  }
}

function statusOf(
  viewModel: ConnectionsViewModel | undefined,
): SefariaElementStatus {
  if (viewModel === undefined) return "empty";
  if (viewModel.state === "data") return "ready";
  return viewModel.state;
}

if (!customElements.get("sefaria-connections-panel")) {
  customElements.define("sefaria-connections-panel", SefariaConnectionsPanel);
}

declare global {
  interface HTMLElementTagNameMap {
    "sefaria-connections-panel": SefariaConnectionsPanel;
  }
}
