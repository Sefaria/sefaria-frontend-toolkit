---
title: "Use the data and text tools › Handle errors in your code"
description: "Tell apart documented Sefaria errors, contract errors, and network or cancellation failures in your own code, and decide what to retry and what to report."
humanReviewed: false
---

<script setup>
import { data as snippets } from "./snippets.data.ts";
</script>

> Created/edited by GitHub Copilot; pending human review.

# Handle errors in your code

A generated call such as `text.getV3Texts({ client, path: { tref } })` either returns a result or throws. Three different failures need three different responses.

| Kind | Returned or thrown | How to detect | Retry? |
| --- | --- | --- | --- |
| Documented HTTP error | Returned | `error` is set; `response.status` has the code | No |
| Response doesn't match the API description | Thrown | Caught: `failure instanceof SefariaContractError` | Usually no. Report it |
| Request failed or was cancelled | Thrown | Any other error, often a `TypeError` or an `AbortError` | Network failure: maybe. Cancellation: no |

This page covers errors in your own code. If a component on a visible page shows an error, see [Troubleshoot a page](/help/troubleshoot-a-page.md).

## Branch on each kind

<CodeLanguageToggle :snippet="snippets['client-errors']" />

After you press Run, you see four lines. The first reports a Sefaria 404 error. The second shows the details of a contract error. The last two report a network failure and a cancellation.

The demo passes stand-in `fetch` functions to `createSefariaClient({ fetch })`. Each case then happens on demand, without the network. In real code, use `createSefariaClient()`.

- **Documented error, returned.** Sefaria may answer with a status that its API description documents as an error. For the texts API, those are 400, 404, and 403. Every operation documents 403 for an API key that is limited to another website. Then you get `{ data: undefined, error, response }`.
  - `error` is the documented body, already checked against the description. For the texts API it is `{ error: string }` for 400 and 404, and `{ error, code, help }` for 403.
  - `response.status` has the status code.
  - If you pass `throwOnError: true`, the call throws that checked body instead.
- **Contract error, thrown.** `SefariaContractError` means the response doesn't match the API description. Causes include:
  - a wrong body shape
  - invalid JSON
  - a content type the description doesn't list (such as an HTML error page)
  - a status the description doesn't document for that operation, such as an unexpected 500

  The error has these fields:
  - `operationId`, `method`, and `status`
  - `path`, the path template, such as `/api/v3/texts/{tref}`
  - `issues`
  - `response`, the original `Response`, if you need headers

- **Anything else, thrown.** Usually the request failed (network, DNS, offline), or you cancelled it through an `AbortSignal` passed as `signal`. A mistake in your own call, such as an invalid `baseUrl`, also lands here. You get the original error or abort reason. The client never turns these into empty or success-shaped data. Treat a cancellation as expected, not as a fault.

## Read a validation path

Each entry in `issues` has these fields:

- `instancePath`: a JSON Pointer to the place in the response that doesn't match. An empty string means the whole response, as in the contract error the demo prints.
- `schemaPath`: which response schema in the API description was used. It isn't the exact rule that failed.
- `keyword`: the kind of mismatch, such as `invalid_type`, `content-type`, or `undocumented-status`.
- `message`: a readable explanation. It is optional in the type, but the client fills it in.
- `unionBranches`: present only on issues found while trying one shape of a union. It lists the attempts, outermost first, as the union's `instancePath`, the zero-based `index` of the shape tried, and the `count` of shapes. Issues with different attempts belong to different guesses about what the value was meant to be. See [What validation catches](/concepts/the-client-and-sefarias-api.md#what-validation-catches) for an example.

The path shows where the mismatch is. It doesn't say how the description should change.

## Should you retry?

The client doesn't retry anything automatically, so the decision is yours.

- A network failure may be worth retrying with backoff.
- A cancellation isn't: your code asked for it.
- A documented 404, such as an unknown reference, is unlikely to change if you simply retry.
- A contract error is also unlikely to go away by itself. Report it.

The client keeps a small in-memory cache per client. It stores only successful, checked responses, so errors are never cached.

## What to report

When you ask for help, include `operationId`, `method`, `path`, `status`, and the `issues` (`instancePath`, `keyword`, `message`). The snippet's report object has exactly these fields. Leave out personal data. See [Get support](/help/troubleshoot-a-page.md#get-support).

<span class="learn-more__label">Learn more:</span> [The client and Sefaria's API](/concepts/the-client-and-sefarias-api.md) · [Client reference](/reference/client.md) {.learn-more}
