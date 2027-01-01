---
title: "Help › Troubleshoot a page"
description: "Match what you see on the page to its cause and fix, or get support."
humanReviewed: false
---

> Created/edited by GitHub Copilot; pending human review.

# Troubleshoot a page

Find what you see below, then follow the fix.

## Read the element's status

Each component has a `status` property with one of four values:

- `empty`: there is nothing to show. No `sref` or `data` was given, or the response had no text.
- `loading`: the element is fetching or preparing text.
- `ready`: the element prepared something to show. It may be partial.
- `error`: something failed. A failed reload of the same reference can keep the previous content alongside the message. A failed change to `sref` replaces the old content so readers do not mistake it for the new reference.

There is no generic ready event, so read `status`.

## Error event details

Every failed load fires `sefaria-<component>-error`, for example `sefaria-source-card-error`. This includes a Reader connections failure and a links response with HTTP 200 and an `error` body. The event bubbles and crosses the component boundary. The five events share the `SefariaComponentErrorDetail` type:

| Field | What it reports |
| --- | --- |
| `sref` | The reference that failed to load. For Reader connections, this is the selected passage. |
| `error` | The original failure, including validation issues if available, or an error representing a documented API response. |
| `status` | The HTTP or data loader status, when known. |
| `body` | The original JSON body when available, including Sefaria's `error`, `code`, `help`, or `ref` if sent. Do not show this raw data to visitors. |
| `keyStatus` | The `x-sefaria-key-status` header when the browser exposes it. Custom loaders do not provide HTTP headers. |

Invalid supplied `data` doesn't fire an error event, because nothing was loaded. [The browser console says what is wrong](#your-supplied-data-is-invalid). Superseded or cancelled loads do not fire one.

```html
<sefaria-source-card sref="Micah 6:8"></sefaria-source-card>
<script>
  const card = document.querySelector("sefaria-source-card");
  card.addEventListener("sefaria-source-card-error", (event) => {
    const { sref, error, status, body, keyStatus } = event.detail;
    console.log({ sref, error, status, body, keyStatus });
    console.log(card.status);
  });
</script>
```

<span class="learn-more__label">Learn more:</span> [How the toolkit works](/concepts/how-the-toolkit-works.md#status) {.learn-more}

## Symptoms

### The page is stuck loading, or Sefaria is unreachable

**What you see:** the loading message stays, or an error message appears and `status` is `error`.

**Why:** the request to Sefaria did not complete. A network failure or a blocked request can cause this. The element keeps the original cause in the event's `error`. It does not retry on its own.

**Fix:**

- Check your network and any content-security rules that block requests to sefaria.org.
- Reload the page, or clear `sref` and set it back to start a new request.

### The reference is invalid or unknown

**What you see:** an error message from Sefaria, and `status` is `error`.

**Why:** text requests can return 404, and links requests can return HTTP 200 with an error body. The component shows Sefaria's message for those responses when it isn't blank. For a 400 or other unexpected error it shows a general message. Use the event for the detail.

**Fix:** check the spelling of `sref`. Try a reference that you know works, such as `Micah 6:8`.

### The API key is restricted or ignored

**What you see:** a site-setup message with HTTP 403, or successful content and a warning in the browser console.

**Why:** when a valid key is restricted to a different website, Sefaria returns 403. The error event carries the original `origin_not_allowed` code and help link. When Sefaria instead ignores a key and serves the request without it, a successful load warns once per page and fires no error event. A failed load reports the ignored key in `detail.keyStatus`.

**Fix:** check the key and its allowed website in your [Sefaria developer settings](https://www.sefaria.org/settings/developer).

### Your supplied data is invalid

**What you see:** "This content couldn't be loaded.", even though `sref` is set, and `status` is `error`. This applies to Text Segment, Bilingual Segment and Source Card.

**Why:** when you set `data`, the element uses it and does not load by `sref`. If the data is invalid or can't be displayed, the element shows that general message and does not fall back to `sref`. The details go to the browser console, not to visitors.

**Fix:** open the browser console and look for a message like this one, which names what failed:

```text
<sefaria-text-segment> can't show its supplied data. /versions invalid_type: Invalid input: expected array, received string
```

Then make the data match the shape the component expects, or remove `data` to load by `sref`. See [Give components your own data](/data-and-text-tools/give-components-your-own-data.md).

### Nothing is shown

**What you see:** a blank or empty message, and `status` is `empty` or `ready`.

**Why:** with `empty`, no `sref` or `data` was given, or the response had no text. With `ready`, Sefaria may have returned no text for the edition you asked for. The component then shows an empty message such as "No primary text is available."

**Fix:** set `sref` or `data`. If the text is empty, try another reference or edition.

### The translation is wrong or missing

**What you see:** the wrong language, or a message that says the language is missing or that another language is shown.

**Why:** `translation-fallback` decides what happens when Sefaria reports that your requested language is absent. Text Segment uses `language`. Two-sided components use `translation-language`. The default depends on the element:

- Text Segment and Bilingual Segment default to `none`. They make no fallback request. Text Segment shows "No french text." Bilingual Segment keeps the primary side and shows that message on the translation side.
- Source Card and Reader default to `default`. They load Sefaria's default translation, which isn't always English. They show a notice that names the missing language and the language shown. For example, the notice for French says "french is unavailable" and then names english. This costs one extra request.
- Set `translation-fallback="default"` on a segment to show the fallback text. The segments show no notice.

No element falls back for an existing empty edition, a failed request, or an exact `version-title`.

**Fix:** pick a language or edition that the reference has. See [Choose what text readers see](/across-components/choose-what-text-readers-see.md).

### The vowels are wrong

**What you see:** vowel points or cantillation marks you didn't want, or missing ones.

**Why:** `vocalization-mode` accepts `taamim_and_nikkud` (the default), `nikkud`, and `none`. The value `none` removes vowel points and cantillation. It also removes sof pasuq (׃) and a paseq (׀) that follows a space. It keeps maqaf and ordinary punctuation. The element rejects other values.

**Fix:** set `vocalization-mode` to the value you want.

### The install fails

**What you see:** a 401, 403, or `E404` error from your package manager.

**Why:** common causes are:

- the wrong package name
- a token without `read:packages`
- an account without access
- a tag or version that doesn't exist

**Fix:** follow [Install and status](/help/install-and-status.md#packages).

### The client throws a validation error in your code

**What you see:** a thrown `SefariaContractError`.

**Why:** Sefaria answered in a way the client does not accept. Examples are an undocumented status, invalid JSON, or a body that doesn't match the schema.

By default, a documented HTTP error whose body passes validation comes back as `result.error`. With `throwOnError: true`, the client throws it. A malformed error body still throws `SefariaContractError`.

Each item in `issues` has an `instancePath`, such as `/versions/0/text`. It points to a place in the response. That place is not necessarily the field at fault.

**Fix:** read `issues` and handle both cases in your code. See [Handle errors in your code](/data-and-text-tools/handle-errors-in-your-code.md) and [The client and Sefaria's API](/concepts/the-client-and-sefarias-api.md).

### The text looks wrong or has unsafe markup

**What you see:** stray tags, odd characters, or markup you don't trust.

**Why:** Sefaria text contains HTML-like markup, and stored text needs cleaning before you show it.

**Fix:** read [Clean text and safety](/concepts/clean-text-and-safety.md).

## Still stuck? Get support {#get-support}

The toolkit is experimental and has one maintainer. There is no promised response time.

To report a problem, [open an issue](https://github.com/Sefaria/sefaria-frontend-toolkit/issues/new) and include:

- the reference, such as `Micah 6:8`
- the component or function
- your browser or runtime, and its version
- the element's `status`
- the error event's `detail` or the thrown error
- the validation path (`instancePath`), if there is one
- the toolkit version. With `alpha`, include the `alpha` value from catalog.json at the time you reproduced the problem. Or reproduce it with a pinned address. Otherwise use the pinned or package version.

If the problem is with Sefaria's texts, translations, or API data, contact Sefaria through its [Contact Us page](https://developers.sefaria.org/page/contact-us).
