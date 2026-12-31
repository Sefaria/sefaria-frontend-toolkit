import type { CoreV3TextsResponse } from "@sefaria/api-client";
import {
  css,
  html,
  nothing,
  type PropertyValues,
  type TemplateResult,
} from "lit";
import type { VocalizationMode } from "@sefaria/text-transform";
import { repeat } from "lit/directives/repeat.js";

import type { SefariaDataSource } from "./data-source.js";
import { resolveSefariaDataSource } from "./data-source-state.js";
import { optionalStringConverter } from "./attribute-converters.js";
import {
  bilingualPairStyles,
  renderBilingualPair,
  type BilingualPairContentLanguage,
  type BilingualPairLayout,
  type BilingualPairSide,
  type BilingualPairSideOrder,
} from "./bilingual-pair.js";
import { validateSuppliedComponentData } from "./component-controller.js";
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
  usesConnectionSelectionLabels,
} from "./prepared-state.js";
import {
  SefariaElement,
  type SefariaElementStatus,
} from "./sefaria-element.js";
import { assertVocalizationMode } from "./vocalization-display.js";
import type {
  SourceCardAttributionViewModel,
  SourceCardDataViewModel,
  SourceCardHeaderViewModel,
  SourceCardItemViewModel,
  SourceCardRequest,
  SourceCardViewModel,
} from "./source-card.js";
import { createSourceCardViewModel } from "./source-card.js";
import { serializeSourceCardSelectors } from "./source-card-request.js";
import {
  acquireSelectedText,
  normalizeTranslationFallback,
  type SelectedTextProgress,
} from "./translation-selection.js";

const loadInputs = [
  "sref",
  "data",
  "source",
  "primaryVersionTitle",
  "translationLanguage",
  "translationFallback",
  "translationVersionTitle",
] as const;

/**
 * Shows a passage as a card. The card has a heading, the text in the primary edition, a translation, and the title of each edition shown. When an edition's source is a valid http(s) address, the title links to it. Any other source appears as plain text.
 *
 * @data `data` takes the body of a successful `GET /api/v3/texts/{tref}` response, typed `CoreV3TextsResponse` from `@sefaria/api-client`. When `data` is defined, the element uses it instead of loading `sref`, even when it is invalid. It treats the value as a status 200 response.
 * @empty The element shows its empty state when the response has no text for either side. The card keeps its heading and edition details. It shows why each side is missing, such as `No primary text is available.`
 * @fires sefaria-source-select - Reports that a reader selected one item in the source card.
 * @eventDetail sefaria-source-select - `position` is the selected segment's position as an array of numbers. `ref` is its reference.
 * @fires sefaria-source-card-error - Reports a failure while loading or validating data from `sref`. See [error event details](/help/troubleshoot-a-page.md#error-event-details).
 * @eventDetail sefaria-source-card-error - SefariaComponentErrorDetail
 */
export class SefariaSourceCard extends SefariaElement {
  /** Lit property metadata for declarative data and presentation state. */
  static override properties = {
    sref: { type: String, useDefault: true },
    data: { attribute: false },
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
    vocalizationMode: {
      type: String,
      attribute: "vocalization-mode",
      useDefault: true,
    },
    hideAttributions: { type: Boolean, attribute: "hide-attributions" },
    showAddressLabels: { attribute: false },
    selectable: { type: Boolean },
    selectedPosition: { attribute: false },
  };

  /** Card structure, heading, collection, and shared pair styles. */
  static override styles = [
    ...SefariaElement.styles,
    css`
      :host {
        container-type: inline-size;
        max-width: 100%;
        min-width: 0;
        border: 1px solid var(--_sefaria-border);
        border-radius: var(--_sefaria-panel-radius);
        padding: 1.25rem;
      }

      header {
        display: var(--_sefaria-source-card-header-display, block);
        margin-block-end: 1.25rem;
        padding-block-end: 0.75rem;
        border-block-end: 1px solid var(--_sefaria-border);
      }

      .ref-heading {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 0.35em;
        max-width: 100%;
        overflow-wrap: anywhere;
        word-break: break-word;
      }

      .ref-heading .english {
        font-family: var(--_sefaria-font-english);
      }

      .ref-heading .hebrew {
        font-family: var(--_sefaria-font-hebrew);
      }
      .payload-label {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0.35rem 1rem;
        font-size: 1.125em;
        font-weight: 700;
        line-height: 1.3;
      }

      .english {
        font-family: var(--_sefaria-font-english);
      }

      .hebrew {
        font-family: var(--_sefaria-font-hebrew);
      }

      .items {
        display: grid;
        gap: 1.25rem;
      }

      .item {
        min-width: 0;
        max-width: 100%;
      }

      .item.selectable {
        position: relative;
        cursor: pointer;
      }

      .item-content {
        min-width: 0;
      }

      .item.selected {
        outline: 2px solid var(--_sefaria-border);
        outline-offset: 0.3rem;
      }

      .segment-label {
        width: 2rem;
        font-size: 0.8em;
        font-weight: 600;
        line-height: 1;
        color: inherit;
        background: transparent;
        border: 0;
        border-radius: var(--_sefaria-control-radius);
        padding: 0.2rem 0.3rem;
        align-self: start;
        cursor: pointer;
      }

      .pair-side {
        display: grid;
        gap: 0.65rem;
        align-items: start;
        min-width: 0;
      }

      .pair-side[data-pair-side="translation"] {
        grid-template-columns: minmax(0, 1fr);
      }

      .pair-side[data-pair-side="translation"][data-adornment="true"] {
        grid-template-columns: auto minmax(0, 1fr);
      }

      .pair-side[data-pair-side="primary"] {
        grid-template-columns: minmax(0, 1fr);
      }

      .pair-side[data-pair-side="primary"][data-adornment="true"] {
        grid-template-columns: minmax(0, 1fr) auto;
      }

      .pair-side[data-pair-side="translation"][data-adornment="true"]
        sefaria-text-segment {
        grid-column: 2;
        grid-row: 1;
      }

      .pair-side[data-pair-side="primary"][data-adornment="true"]
        .segment-label {
        grid-column: 2;
        grid-row: 1;
      }

      .pair-side[data-pair-side="primary"][data-adornment="true"]
        sefaria-text-segment {
        grid-column: 1;
        grid-row: 1;
      }

      .segment-label.english {
        font-family: var(--_sefaria-font-english);
      }

      .segment-label.hebrew {
        font-family: var(--_sefaria-font-hebrew);
      }

      .segment-select-control {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }

      .segment-select-control:focus {
        position: static;
        width: auto;
        height: auto;
        margin: 0 0 0.5rem;
        padding: 0.35rem 0.5rem;
        overflow: visible;
        clip: auto;
        white-space: normal;
      }

      .segment-label:focus-visible {
        outline: 2px solid currentColor;
        outline-offset: 2px;
      }

      .item + .item {
        border-block-start: 1px solid var(--_sefaria-border);
        padding-block-start: 1.25rem;
      }

      .attributions {
        display: grid;
        gap: 0.45rem;
        margin-block-start: 1.25rem;
        padding: 1rem;
        border-block-start: 1px solid var(--_sefaria-border);
        border-radius: 0.4rem;
        background: var(--_sefaria-surface-muted);
        color: var(--_sefaria-fg-muted);
        font-size: 0.8125em;
      }

      .attribution {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35em;
        margin: 0;
        min-width: 0;
      }

      .attribution > * {
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .attribution-label {
        font-weight: 600;
      }

      .version-title-link {
        color: var(--_sefaria-link);
        text-underline-offset: 0.16em;
      }

      .version-title-link:focus-visible {
        border-radius: 0.15em;
        outline: 2px solid var(--_sefaria-accent);
        outline-offset: 0.18em;
      }

      .version-source::before {
        content: "— ";
      }
    `,
    bilingualPairStyles,
  ];

  /** The Sefaria reference to load when `data` isn't set. */
  declare sref: string;
  /** Sefaria API response data to render. When it's set, the element doesn't fetch anything. */
  declare data: unknown | undefined;
  /** Where this element gets its data, instead of the shared data source. */
  declare source: SefariaDataSource | undefined;
  /** Exact title of the edition to show as the primary text. */
  declare primaryVersionTitle: string | undefined;
  /** Exact title of the edition to show as the translation. */
  declare translationVersionTitle: string | undefined;
  /** Preferred translation language. `translationFallback` controls what happens when Sefaria has none. */
  declare translationLanguage: string | undefined;
  /** What happens when the preferred translation language is missing: `default` loads Sefaria's default translation, `none` shows a status such as "No french text.". */
  declare translationFallback: "default" | "none";

  /** Which text to show: `primary`, `translation` or `both`. */
  declare contentLanguage: BilingualPairContentLanguage;

  /** How each pair of texts is arranged: `auto`, `stacked` or `side-by-side`. */
  declare layout: BilingualPairLayout;

  /** Which text comes first side by side: `primary-first` or `translation-first`. */
  declare sideOrder: BilingualPairSideOrder;
  /** How much Hebrew vowel and cantillation marking to keep. `none` removes both. */
  declare vocalizationMode: VocalizationMode;
  /** Whether small reference labels are shown beside the texts. */
  declare showAddressLabels: boolean;
  /** Lets readers select the verses that have their own reference. */
  declare selectable: boolean;
  /** Position of the selected verse, as an array of numbers rather than a reference. */
  declare selectedPosition: readonly number[] | undefined;

  /** Hides the edition attribution. */
  declare hideAttributions: boolean;

  #active:
    | {
        readonly id: number;
        readonly controller: AbortController;
        readonly progress: SelectedTextProgress;
      }
    | undefined;
  #nextOperationId = 1;
  #declarativeActive = false;
  #resumeOnConnect = false;
  #interruptedProgress: SelectedTextProgress | undefined;
  #committedViewModel: SourceCardViewModel | undefined;
  #committedRef: string | undefined;
  #ownedViewModel: SourceCardViewModel | undefined;
  #loadAlert: string | undefined;

  constructor() {
    super();
    this.sref = "";
    this.data = undefined;
    this.source = undefined;
    this.primaryVersionTitle = undefined;
    this.translationVersionTitle = undefined;
    this.translationLanguage = undefined;
    this.translationFallback = "default";
    this.contentLanguage = "both";
    this.layout = "auto";
    this.sideOrder = "primary-first";
    this.vocalizationMode = "taamim_and_nikkud";
    this.hideAttributions = false;
    this.showAddressLabels = true;
    this.selectable = false;
    this.selectedPosition = undefined;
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
      this.#interruptedProgress = this.#active.progress;
      this.#active.controller.abort(
        new DOMException("Source card disconnected.", "AbortError"),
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
      this.#interruptedProgress = undefined;
      this.#resumeOnConnect = false;
      this.#reconcile();
    }
  }

  /** Reveals the selected control without requesting or changing data. */
  async revealSelection(): Promise<void> {
    await this.updateComplete;
    const control = this.renderRoot.querySelector<HTMLButtonElement>(
      '.segment-label[aria-pressed="true"], .segment-select-control[aria-pressed="true"]',
    );
    control?.scrollIntoView({ block: "nearest" });
    control?.focus({ preventScroll: true });
  }

  protected override render() {
    assertVocalizationMode(this.vocalizationMode);
    const viewModel = this.#viewModel;
    if (!viewModel) {
      return nothing;
    }

    switch (viewModel.state) {
      case "loading":
        return html`<p role="status" aria-live="polite">
          ${viewModel.message}
        </p>`;
      case "error":
        return html`<p role="alert">${viewModel.message}</p>`;
      case "empty":
        return html`
          ${this.#loadAlert === undefined ? nothing : html`<p role="alert">${this.#loadAlert}</p>`}
          ${this.#renderHeader(viewModel.header)}
          <p role="status" aria-live="polite">
            ${viewModel.absent.map((side) => side.message).join(" ")}
          </p>
          ${this.#renderAttributions(viewModel.attributions)}
        `;
      case "data": {
        const absentMessages = this.#absentMessages(viewModel);
        return html`
          ${this.#loadAlert === undefined ? nothing : html`<p role="alert">${this.#loadAlert}</p>`}
          ${this.#renderHeader(viewModel.header)}
          ${
            absentMessages.length === 0
              ? nothing
              : html`<p role="status" aria-live="polite">
                  ${absentMessages.join(" ")}
                </p>`
          }
          <section class="items" aria-label="Source text">
            ${repeat(
              viewModel.items,
              (item) => positionKey(item.position),
              (item) => this.#renderItem(item),
            )}
          </section>
          ${this.#renderAttributions(viewModel.attributions)}
        `;
      }
    }
  }

  #absentMessages(viewModel: SourceCardDataViewModel): string[] {
    return [
      ...new Set(
        viewModel.items.flatMap((item) =>
          item.pair.state === "partial" ? [item.pair.absent.message] : [],
        ),
      ),
    ];
  }

  #reconcile(): void {
    if (!this.isConnected) {
      this.#resumeOnConnect = true;
      return;
    }
    if (this.data !== undefined) {
      this.#declarativeActive = true;
      this.#cancelActive("Superseded by supplied source-card data.");
      try {
        this.#commit(this.#project(this.data));
      } catch (error) {
        this.#commit({
          state: "error",
          errorKind: "validation",
          message:
            error instanceof Error
              ? error.message
              : "Supplied source-card data is invalid.",
        });
      }
      return;
    }

    const sref = this.sref.trim();
    if (sref.length === 0) {
      this.#cancelActive("Source-card inputs were cleared.");
      if (this.#declarativeActive) this.#clear();
      this.#declarativeActive = false;
      return;
    }

    this.#declarativeActive = true;
    this.#startLoad(sref);
  }

  #startLoad(sref: string): void {
    this.#cancelActive("Superseded source-card load.");
    const active = {
      id: this.#nextOperationId++,
      controller: new AbortController(),
      progress: this.#interruptedProgress ?? { fallback: false },
    };
    this.#interruptedProgress = undefined;
    this.#active = active;
    this.#publish({
      state: "loading",
      message: `Loading ${sref}.`,
    });
    void this.#load(sref, active);
  }

  async #load(
    sref: string,
    active: {
      readonly id: number;
      readonly controller: AbortController;
      readonly progress: SelectedTextProgress;
    },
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
      const request = this.#request(sref);
      const versions = serializeSourceCardSelectors(request);
      const source = resolveSefariaDataSource(this.source);
      if (source.kind === "disabled") {
        throw new Error("Sefaria data loading is disabled.");
      }
      received = await acquireSelectedText(
        source,
        sref,
        versions,
        request.translationLanguage,
        request.translationFallback ?? "default",
        signal,
        active.progress,
      );
      if (!isCurrent()) return;
      if (received.status !== 200)
        throw new ComponentResponseError("api-error", received);
      const viewModel = this.#project(received.payload, request);
      if (viewModel.state === "error") throw new Error(viewModel.message);
      if (!isCurrent()) return;
      this.#active = undefined;
      this.#commit(viewModel, sref);
      if (active.progress.ignoredKey) warnIgnoredKey(this.ownerDocument);
    } catch (error) {
      if (!isCurrent()) return;
      const detail = await componentLoadErrorDetail(
        error,
        sref,
        signal,
        received,
      );
      if (!isCurrent()) return;
      this.#active = undefined;
      this.#publishDataSourceFailure(sref, componentLoadMessage(detail));
      this.dispatchEvent(
        new CustomEvent("sefaria-source-card-error", {
          bubbles: true,
          composed: true,
          detail,
        }),
      );
    }
  }

  #project(payload: unknown, request?: SourceCardRequest): SourceCardViewModel {
    const validated = validateSuppliedComponentData<CoreV3TextsResponse>(
      { method: "GET", path: "/api/v3/texts/{tref}", status: 200 },
      payload,
    );
    return createSourceCardViewModel(
      validated,
      request ?? this.#request(this.sref.trim() || validated.ref),
    );
  }

  #request(sref: string): SourceCardRequest {
    return {
      tref: sref,
      ...(this.translationLanguage === undefined
        ? {}
        : { translationLanguage: this.translationLanguage }),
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
  }

  #cancelActive(message: string): void {
    const active = this.#active;
    if (active === undefined) return;
    this.#active = undefined;
    active.controller.abort(new DOMException(message, "AbortError"));
  }

  get #viewModel(): SourceCardViewModel | undefined {
    return getPreparedState<SourceCardViewModel>(this);
  }

  #publish(viewModel: SourceCardViewModel | undefined): void {
    this.#loadAlert = undefined;
    this.#ownedViewModel = viewModel;
    setPreparedState(this, viewModel);
  }

  #commit(viewModel: SourceCardViewModel, sref?: string): void {
    this.#committedViewModel = viewModel;
    this.#committedRef = sref;
    this.#publish(viewModel);
  }

  #clear(): void {
    this.#committedViewModel = undefined;
    this.#committedRef = undefined;
    if (this.#viewModel === this.#ownedViewModel) this.#publish(undefined);
    this.#ownedViewModel = undefined;
  }

  #publishDataSourceFailure(sref: string, message: string): void {
    const retained =
      this.#committedRef === sref ? this.#committedViewModel : undefined;
    if (retained?.state === "data" || retained?.state === "empty") {
      this.#publish(retained);
      this.#loadAlert = message;
    } else {
      this.#publish({ state: "error", errorKind: "validation", message });
    }
  }

  #renderItem(item: SourceCardItemViewModel): TemplateResult {
    const selectable = this.#isSelectable(item);
    const hiddenControl =
      selectable && !this.showAddressLabels
        ? this.#renderSelectionControl(
            item.position,
            item.ref!,
            "segment-select-control",
            usesConnectionSelectionLabels(this) ? "Show connections" : "Select",
          )
        : nothing;

    return html`<div
      class=${this.#itemClass(item)}
      data-position=${positionKey(item.position)}
      @click=${(event: MouseEvent) => this.#handleItemClick(event, item)}
    >
      ${hiddenControl}
      <div class="item-content">
        ${renderBilingualPair(
          item.pair,
          {
            contentLanguage: this.contentLanguage,
            layout: this.layout,
            sideOrder: this.sideOrder,
            vocalizationMode: this.vocalizationMode,
            announceAbsent: false,
          },
          selectable && this.showAddressLabels
            ? (side) => this.#renderAddressLabel(item, side)
            : undefined,
        )}
      </div>
    </div>`;
  }

  #renderAddressLabel(
    item: SourceCardItemViewModel,
    side: BilingualPairSide,
  ): TemplateResult {
    const language = side === "primary" ? "hebrew" : "english";
    return this.#renderSelectionControl(
      item.position,
      item.ref!,
      `segment-label ${language}`,
      formatAddressLabel(item.addressLabel!, language),
      language === "hebrew" ? "he" : "en",
    );
  }

  #renderSelectionControl(
    position: readonly number[],
    ref: string,
    className: string,
    content: string,
    language?: string,
  ): TemplateResult {
    return html`<button
      type="button"
      class=${className}
      title=${ref}
      aria-label=${
        usesConnectionSelectionLabels(this)
          ? `Show connections for ${ref}`
          : `Select ${ref}`
      }
      aria-pressed=${
        this.selectedPosition !== undefined &&
        positionKey(position) === positionKey(this.selectedPosition)
      }
      @click=${(event: MouseEvent) => {
        event.stopPropagation();
        this.#selectItem(position, ref);
      }}
    >
      <span lang=${language ?? nothing}>${content}</span>
    </button>`;
  }

  #isSelectable(
    item: SourceCardItemViewModel,
  ): item is SourceCardItemViewModel & {
    readonly ref: string;
    readonly addressLabel: string;
  } {
    return (
      this.selectable &&
      item.ref !== undefined &&
      item.addressLabel !== undefined
    );
  }

  #itemClass(item: SourceCardItemViewModel): string {
    const classes = ["item"];
    if (this.#isSelectable(item)) classes.push("selectable");
    if (
      this.#isSelectable(item) &&
      this.selectedPosition !== undefined &&
      positionKey(item.position) === positionKey(this.selectedPosition)
    ) {
      classes.push("selected");
    }
    return classes.join(" ");
  }

  #handleItemClick(event: MouseEvent, item: SourceCardItemViewModel): void {
    if (!this.#isSelectable(item)) return;
    if (
      event
        .composedPath()
        .some(
          (target) =>
            target instanceof Element &&
            target.matches(
              "a, button, input, select, textarea, summary, [contenteditable='true']",
            ),
        )
    ) {
      return;
    }
    const selection = this.ownerDocument.getSelection();
    if (selection !== null && !selection.isCollapsed) return;
    this.#selectItem(item.position, item.ref);
  }

  #selectItem(position: readonly number[], ref: string): void {
    this.dispatchEvent(
      new CustomEvent("sefaria-source-select", {
        detail: { position: [...position], ref },
        bubbles: true,
        composed: true,
      }),
    );
  }

  #renderHeader(header: SourceCardHeaderViewModel): TemplateResult {
    return html`<header>
      <span class="ref-heading"
        ><span class="english" lang="en" dir="ltr">${header.ref}</span
        ><span class="hebrew" lang="he" dir="rtl">${header.heRef}</span></span
      >
    </header>`;
  }

  #renderAttributions(
    attributions: readonly SourceCardAttributionViewModel[],
  ): TemplateResult | typeof nothing {
    if (this.hideAttributions) {
      return nothing;
    }
    const visible = attributions.filter(
      (attribution) =>
        this.contentLanguage === "both" ||
        this.contentLanguage === attribution.side,
    );
    if (visible.length === 0) {
      return nothing;
    }

    return html`<section class="attributions" aria-label="Text editions">
      ${visible.map((attribution) => this.#renderAttribution(attribution))}
    </section>`;
  }

  #renderAttribution(
    attribution: SourceCardAttributionViewModel,
  ): TemplateResult {
    const label =
      attribution.side === "primary" ? "Primary text:" : "Translation:";
    const sourceUrl = attribution.versionSourceUrl ?? null;
    const source =
      attribution.versionSource === null || sourceUrl !== null
        ? nothing
        : html`<span class="version-source"
            >${attribution.versionSource}</span
          >`;
    const title =
      sourceUrl === null
        ? html`<span class="version-title">${attribution.versionTitle}</span>`
        : html`<a
            class="version-title version-title-link"
            href=${sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            >${attribution.versionTitle}</a
          >`;

    return html`<p class="attribution" data-side=${attribution.side}>
      <span class="attribution-label">${label}</span>
      ${title} ${source}
      ${attribution.languageFamilyName === undefined ? nothing : html`<span class="edition-language">(${attribution.languageFamilyName})</span>`}
      ${attribution.unavailableTranslationLanguage === undefined ? nothing : html`<span class="translation-fallback" role="status">${attribution.unavailableTranslationLanguage} is unavailable; showing ${attribution.languageFamilyName}.</span>`}
    </p>`;
  }
}

function statusOf(
  viewModel: SourceCardViewModel | undefined,
): SefariaElementStatus {
  if (viewModel === undefined) return "empty";
  if (viewModel.state === "data") return "ready";
  return viewModel.state;
}

function positionKey(position: readonly number[]): string {
  return position.length === 0 ? "root" : position.join(".");
}

function formatAddressLabel(
  label: string,
  language: "english" | "hebrew",
): string {
  if (language === "english" || !/^[1-9]\d*$/.test(label)) return label;
  const value = Number(label);
  if (!Number.isSafeInteger(value)) return label;
  return encodeHebrewNumeral(value);
}

function encodeHebrewNumeral(value: number): string {
  const groups: number[] = [];
  for (let remaining = value; remaining > 0;) {
    groups.unshift(remaining % 1000);
    remaining = Math.floor(remaining / 1000);
  }
  return groups
    .flatMap((group, index) => {
      if (group === 0) return [];
      const letters = encodeHebrewGroup(group);
      return [
        index < groups.length - 1
          ? `${punctuateHebrewNumeral(letters)}\u05f3`.replace(
              "\u05f3\u05f3",
              "\u05f3",
            )
          : punctuateHebrewNumeral(letters),
      ];
    })
    .join("");
}

function encodeHebrewGroup(value: number): string {
  const hundreds = ["", "\u05e7", "\u05e8", "\u05e9"];
  const tens = [
    "",
    "\u05d9",
    "\u05db",
    "\u05dc",
    "\u05de",
    "\u05e0",
    "\u05e1",
    "\u05e2",
    "\u05e4",
    "\u05e6",
  ];
  const ones = [
    "",
    "\u05d0",
    "\u05d1",
    "\u05d2",
    "\u05d3",
    "\u05d4",
    "\u05d5",
    "\u05d6",
    "\u05d7",
    "\u05d8",
  ];
  let remaining = value;
  let result = "";
  while (remaining >= 400) {
    result += "\u05ea";
    remaining -= 400;
  }
  result += hundreds[Math.floor(remaining / 100)] ?? "";
  remaining %= 100;
  if (remaining === 15) return `${result}\u05d8\u05d5`;
  if (remaining === 16) return `${result}\u05d8\u05d6`;
  result += tens[Math.floor(remaining / 10)] ?? "";
  result += ones[remaining % 10] ?? "";
  return result;
}

function punctuateHebrewNumeral(letters: string): string {
  return letters.length === 1
    ? `${letters}\u05f3`
    : `${letters.slice(0, -1)}\u05f4${letters.slice(-1)}`;
}

if (!customElements.get("sefaria-source-card")) {
  customElements.define("sefaria-source-card", SefariaSourceCard);
}

declare global {
  interface HTMLElementTagNameMap {
    "sefaria-source-card": SefariaSourceCard;
  }
}
