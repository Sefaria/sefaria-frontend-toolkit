---
title: "Use components › Add the complete Reader"
description: "Add the complete Reader, a finished reading surface with text, connections, history and a Back button, and add your own toolbar actions."
---

> Created/edited by GitHub Copilot; pending human review.

<script setup>
import LiveEditor from "../.vitepress/theme/LiveEditor.vue";
import reader from "../../examples/site-snippets/reader.html?raw";
</script>

# Add the complete Reader

The Reader, `<sefaria-reader>`, is the recommended choice when you want a finished reading surface instead of assembling one from parts. It's a composition of two components, a Source Card and a Connections Panel, plus navigation. Give it a reference and it shows the text, the connections, a Back button, and a history trail (breadcrumbs).

## What the Reader shows

The Reader puts a Source Card and a Connections Panel side by side, and adds navigation.

- **Text** is a [Source Card](/use-components/show-an-attributed-passage.md) without its header. It shows the surrounding section with the requested verse selected. For Micah 6:8, that is the chapter Micah 6 with verse 8 selected.
- **Connections** is a [Connections Panel](/use-components/show-commentary-and-connected-texts.md).

## Add the Reader and your own toolbar actions

The example opens `Micah 6:8` and adds a Bookmark button inside the Reader. A CSS rule gives the Reader a fixed height of `28rem`, so its text and connections panes scroll inside it. To try changes, choose Edit, change the code, and choose Run.

The Reader has one slot, `toolbar-actions`. Elements you put in it appear after the Reader's own toolbar controls. Usually that is a button, but a link or a small menu works too. In the click handler of the example button, read `reader.selectedRef`, the reference of the selected item. It is `Micah 6:8` after loading and `Micah 6:7` after a reader selects that verse. In the example, choosing Bookmark shows `Bookmarked Micah 6:8.` The click makes no request.

<LiveEditor :code="reader" title="Reader with a Bookmark button" />

<span class="learn-more__label">Learn more:</span> [Make components respond to each other](/across-components/make-components-respond-to-each-other.md) · [Reference › Components](/reference/components.md) {.learn-more}

## What the Reader adds

Beyond the two parts, the Reader adds:

- **Verse selection.** Selecting a verse loads that verse's connections.
- **Opening connections.** Choosing a connection opens that text as a new history entry.
- **History.** Back and the breadcrumbs return to earlier entries.
- **A toolbar.** Add your own actions with `slot="toolbar-actions"`.
- **Shared choices.** One data source and one set of text choices carry across navigation.
- **State and events.** Reader-level state and events, such as selectedRef.
- **A narrow layout.** At 40rem wide or less, a Text/Connections switch shows one pane at a time.

## What your page does

Your page owns:

- The layout: where the Reader sits and how big it is.
- The reference the Reader opens (`sref`).
- The text choices.
- Any extra toolbar buttons.
- Anything outside the Reader, such as bookmarks, analytics, or updating other components.

The Reader's interaction events tell your page what happened. They are cancelable. Call `event.preventDefault()` to stop the Reader's own response. `sefaria-reader-error` is a notification and can't be canceled. See [Reference › Components](/reference/components.md#events) for details on each event.

## Attributes

- `sref`: the reference to open.
- `active-pane`: which pane shows on a narrow Reader, `source` (the default) or `connections`.
- `primary-version-title` and `translation-version-title` choose editions for the reference you open and its section. When a reader opens a connection, `translation-language` carries over. Those exact edition titles don't.
- `layout`, `content-language`, `side-order`, `vocalization-mode`, `translation-language`, `translation-fallback`, and `hide-attributions` are text attributes. The Reader passes them to the Source Card inside it. See [Show Hebrew and translation together](/use-components/show-text/hebrew-and-translation.md) for what they do. Here `layout` arranges Hebrew and translation inside the text, not the Reader's panes.
- `translation-fallback`: the Reader's default is `default`. See [Choose what text readers see](/across-components/choose-what-text-readers-see.md) for the choices.

Read-only properties include `status`, `selectedRef`, `canGoBack`, and `currentEntryId`.

For every attribute, see [Reference › Components](/reference/components.md#sefaria-reader).

## Events

These events bubble and cross the component boundary. The `detail` of an interaction event includes `originEntryId`, the history entry where it happened.

| Event | When it fires | `detail` |
| --- | --- | --- |
| `sefaria-reader-source-select` | A reader selected a verse. Cancel it with `preventDefault()` to keep the Reader from selecting that verse. | `{ originEntryId, position, ref }` |
| `sefaria-reader-connection-select` | A reader opened a connection. Cancel it with `preventDefault()` to keep the Reader from opening that text. | `{ originEntryId, id, targetRef }` |
| `sefaria-reader-back` | A reader asked to go back to the previous entry. Cancel it with `preventDefault()` to stay on the current entry. | `{ originEntryId }` |
| `sefaria-reader-error` | A source or connections load failed. | [Shared error detail](/help/troubleshoot-a-page.md#error-event-details) |

For every Reader event, see [Reference › Components](/reference/components.md#sefaria-reader).

## How many requests it makes

The Reader makes several requests.

- A fresh load of `Micah 6:8` makes three: the verse's text, its chapter's text, and its connections.
- If your preferred translation language isn't available and `translation-fallback` is `default`, a load can make up to four text requests plus one connections request. With `none`, there is no fallback text request, so a load stays at three.
- Selecting another verse makes one connections request.
- Opening a connection makes up to three requests: its text, its section, and its connections. With a missing translation language and `translation-fallback="default"`, it can make up to five. With `none`, it stays at three.
- Back makes none. Changing a connections category or page makes none.

## When there's nothing to show

Read `status` from the element in JavaScript. It is `empty`, `loading`, `ready`, or `error`.

| Situation | What readers see | `status` | Error event |
| --- | --- | --- | --- |
| Loading, including a new location | A loading message. What's already open stays visible. | `loading` | No |
| The reference you set can't be opened: Sefaria can't be reached, or it isn't a reference | An alert with the error message | `error` | `sefaria-reader-error` |
| Opening a connection fails, or only the connections fail | An alert. The current text stays. A failed link click names the destination in the alert. | `error` | `sefaria-reader-error` |
| The passage has no text, whether you set it or a reader opened it from a connection | A message such as `No primary text is available.` | `empty` | No |
| Nothing set yet: no `sref` | Nothing | `empty` | No |

If you set a different `sref` and its text fails to load, Reader hides the old text. A failed click inside Reader keeps the current passage and history. Listen for `sefaria-reader-error` to handle either failure or a connections failure. It bubbles and crosses the component boundary. Use its details for diagnostics and let Reader's alert explain the failure to visitors.

<span class="learn-more__label">Learn more:</span> [Troubleshoot a page](/help/troubleshoot-a-page.md) · [Component events](/reference/components.md#events) · [Reader empty-state detail](/reference/components.md#sefaria-reader) {.learn-more}

## Use your own data

The Reader has no `data` property. If your host already has text or links, give the Reader a custom loader (`kind: "custom"`) with `getText` and `getLinks`. See [Control loading](/data-and-text-tools/give-components-your-own-data.md#control-loading).

## When to compose instead

Use the complete Reader when you want its Source Card, Connections Panel, and built-in navigation and history in one surface. To get your own pane layout, several synchronized text panes, or your own navigation controls, compose individual components instead. See the [Composed multi-pane Reader](/examples/composed-multi-pane-reader.md) example.

## Next steps

- [Make components respond to each other](/across-components/make-components-respond-to-each-other.md) to keep other parts of your page in sync.
- [Show commentary and connected texts](/use-components/show-commentary-and-connected-texts.md) for the connections panel on its own.
- [How the toolkit works](/concepts/how-the-toolkit-works.md) for background.
- [Reference › Components](/reference/components.md) for every attribute and event.
