---
title: "Concepts › The client and Sefaria's API"
description: "How the toolkit's client is generated from a pinned copy of Sefaria's API description, what it corrects and checks, and how its short-lived cache and drift check work."
humanReviewed: false
---

> Created/edited by GitHub Copilot; pending human review.

# The client and Sefaria's API

The toolkit talks to Sefaria through one small piece of code, the public npm package `@sefaria/api-client`. See [Install and status](/help/install-and-status.md) for exact versions and browser imports. This page explains where the client's types come from, what it checks, and how its cache behaves. It doesn't teach individual endpoints. For those, see [Sefaria's API reference](https://developers.sefaria.org).

## Where the client's types come from

Sefaria publishes a machine-readable description of its API, in a format called OpenAPI. The toolkit generates its types from that description.

The toolkit keeps a copy of Sefaria's description. It doesn't fetch a new one at build time. The file `packages/client/openapi/upstream.json` holds the exact bytes of `docs/openAPI.json` from the Sefaria-Project repository. The file `packages/client/openapi/source.json` records the repository, the path, the commit SHA, and a SHA-256 checksum. Generation checks the bytes against the checksum. It stops if they differ.

From that copy, `pnpm openapi:generate` produces:

- the types
- one function for each of the 62 operations
- the schemas and response validators

A schema states which fields a JSON body must have and what type each one is. Generated files sit under `packages/client/src/generated`. Each has a header that says "Do not edit" and names the Sefaria commit. Running `pnpm openapi:check` regenerates the files and fails if the committed ones are stale.

The generated code is not the whole client. A small hand-written layer around it adds response checking and the cache. You create a client with `createSefariaClient()`.

The client changes when the pinned copy changes, when the corrections change, or when the generator changes.

## What the toolkit corrects

Sefaria's description doesn't always match what the server returns. The toolkit fixes these differences in `packages/client/openapi/overlay.yaml`. It's an OpenAPI Overlay, a standard format that lists edits to apply to an OpenAPI file. Generation merges the overlay into the pinned copy. It then generates the client from the result.

The policy is to review the pinned Sefaria source and its tests before adding a correction. A deployed response is used when the source doesn't show the shape.

Each correction has guards. A guard is a precondition that checks the part of the upstream file the correction changes. It can require that the part is absent, equal to an expected value, or matches a hash.

Generation checks the guards before it applies the overlay. If one fails, generation stops with an error.

A guard proves that the part still has the shape it had when the correction was written. It doesn't prove the correction is still needed. A person decides that when a guard fails or Sefaria changes its file.

<span class="learn-more__label">Learn more:</span> [The list of corrections](/reference/api-corrections.md) · [Client reference](/reference/client.md) {.learn-more}

## What validation catches

Before the client returns a response, it checks it against the contract for that method, path, and status. It parses JSON bodies with Zod, a schema library. That covers success bodies and the error bodies Sefaria documents. The content type must match a documented type.

One operation is checked differently. `GET /api/img-gen/{tref}` returns a PNG image. The client checks its status and content type, and it doesn't check the image with a schema.

A response fails the check in any of these cases:

- It has an undocumented status.
- It isn't valid JSON.
- It doesn't match its schema.

The client then throws `SefariaContractError`. The error carries:

- `operationId`, `method`, `path`, and `status`
- `issues`, a list of what failed
- the original `response`

Each entry in `issues` has an `instancePath`, a `schemaPath` (a location in the contract), and a `keyword`. It may also have a `message`. The example omits the other fields.

```json
{
  "instancePath": "/versions/0/text",
  "schemaPath": "…",
  "keyword": "invalid_union"
}
```

`instancePath` is a JSON Pointer, a path into the JSON that the client received. Each segment is a key or an array position, so `/versions/0/text` means the `text` field of the first item in `versions`. The root of the response is the empty string.

`keyword` is Zod's issue code for a schema failure. Other checks use categories such as `invalid-json` and `content-type`.

Some responses can take more than one shape. Zod calls this a union. For example, each `/api/links` item is either a text link or a sheet link. When a value matches none of the shapes, the `invalid_union` issue is followed by the issues of each shape that was tried. Each of those carries `unionBranches`, which tells you which attempt it came from. In the example below, item 1 has a number where a string belongs. The first issue is from the text-link attempt (index 0) and the second is from the sheet-link attempt (index 1). The sheet-link attempt also reports fields that a text link never has, such as `isSheet`. Those only matter if the item was meant to be a sheet link.

```json
[
  { "instancePath": "", "keyword": "invalid_union" },
  {
    "instancePath": "/1",
    "keyword": "invalid_union",
    "unionBranches": [{ "instancePath": "", "index": 0, "count": 2 }]
  },
  {
    "instancePath": "/1/collectiveTitle/en",
    "keyword": "invalid_type",
    "unionBranches": [
      { "instancePath": "", "index": 0, "count": 2 },
      { "instancePath": "/1", "index": 0, "count": 2 }
    ]
  },
  {
    "instancePath": "/1/collectiveTitle/en",
    "keyword": "invalid_type",
    "unionBranches": [
      { "instancePath": "", "index": 0, "count": 2 },
      { "instancePath": "/1", "index": 1, "count": 2 }
    ]
  },
  {
    "instancePath": "/1/isSheet",
    "keyword": "invalid_value",
    "unionBranches": [
      { "instancePath": "", "index": 0, "count": 2 },
      { "instancePath": "/1", "index": 1, "count": 2 }
    ]
  }
]
```

The example leaves out `schemaPath`, `message`, and the other sheet-link issues. A shape rejected only because the value is the wrong JSON type, such as an error object where an array arrived, isn't expanded.

Read it as where in the response the check failed. It isn't always the exact field at fault. It also doesn't tell you what correction the description needs. Something else may be wrong, such as the response itself or a fake `fetch` you supplied in a test.

If you report a validation error, include the `operationId`, the `status`, and each issue's `instancePath`, `keyword`, and `unionBranches` when present. [Handle errors in your code](/data-and-text-tools/handle-errors-in-your-code.md) shows how to read these fields.

### HTTP errors and network failures

By default, a documented non-2xx response whose body passes validation comes back as `result.error`. With `throwOnError: true`, the client throws it instead. Error-shaped payloads that Sefaria documents under HTTP 200 stay in `result.data`.

A network failure or an abort passes through unchanged. The client doesn't turn either one into empty data.

## API keys

Most operations work without a key. A few, such as semantic search (`ai.postKnnSearch`), need one. Pass the key when you create the client:

```ts
const client = createSefariaClient({ apiKey: sefariaApiKey });
```

The client sends the key in the `x-api-key` header on every request, to whatever `baseUrl` you configure. Use a key only with Sefaria or a server you trust. The client doesn't check which operations need a key. Without one, a key-only operation returns Sefaria's HTTP 401 error in `result.error`.

Sefaria reports a key problem in different ways:

- If a key that starts with `sfr_` is unknown or revoked, an operation that doesn't need a key still answers as if no key was sent. The same happens when a request repeats the `x-api-key` header. The response then carries `x-sefaria-key-status: not_accepted`.
- An accepted key gets no such header. A single older key without the `sfr_` prefix doesn't get it either, so a missing header doesn't prove that the key was accepted.
- A key limited to one website gets an HTTP 403 `origin_not_allowed` error from any other origin, including a server that sends no `Origin`.

## The response cache

Each client has its own in-memory cache. Clients don't share a cache, and the cache isn't saved anywhere. When you discard the client, its cache goes with it.

The defaults are:

- `100 entries`
- `10 MiB` of response bodies
- `five minutes`

You can change them inside the `cache` option:

```ts
createSefariaClient({
  cache: { ttlMs: 30_000, maxEntries: 50, maxBytes: 1_048_576 },
});
```

Pass `cache: false` to turn the cache off. The three limits go inside `cache`, not at the top level. The shape is `cache: { ttlMs, maxEntries, maxBytes }`.

The cache stores a response only when all of these are true:

- It's a `GET` response with status 200.
- It passed validation.
- It came from a generated operation.

It doesn't store any of these:

- requests that carry credentials
- conditional requests
- a few operations the client marks as not cacheable
- error-shaped answers

The cache key includes the method, the URL, the headers, and the fetch settings. An API key is a header, so a request with a key can be cached, but never answers a request with a different key or none.

A cache hit means fewer network requests. The data is the same validated data the first request returned. The cache doesn't change who owns the data or what it looks like.

<span class="learn-more__label">Learn more:</span> [Client reference](/reference/client.md) · [How the toolkit works](/concepts/how-the-toolkit-works.md) {.learn-more}

## How drift is detected

Drift is when Sefaria's published description moves away from the pinned copy. The command `pnpm openapi:drift` looks for it. It finds the latest commit on the default branch of Sefaria-Project that changed `docs/openAPI.json`. It downloads that file and compares it with the pin. It reports added, removed, and changed paths and schemas. It also reports which correction guards would fail. A failed request or an unreadable file is an error, not "no drift".

A GitHub Actions workflow, `openapi-drift.yml`, runs the command every day and on demand. When drift exists, it creates or updates the open issue labeled `openapi-drift`. When the pin matches again, it closes that issue. It doesn't change the pin. A maintainer refreshes it.

The workflow also has an optional step. It requests Copilot's coding agent and asks it to prepare a draft pull request. That step needs a separate token. It isn't yet proven end to end.

Between drift checks, validation can still catch responses that break the pinned, corrected contract, for operations your code calls.

## What this page doesn't cover

The client doesn't retry requests, merge duplicate requests, or keep data after you discard it. It has no shared cache.

For documentation freshness, `pnpm check:api-docs` checks that the toolkit's own (non-generated) exported declarations and selected properties have JSDoc. It doesn't compare reference pages with the code.

If something on this page doesn't match what you see, [get support](/help/troubleshoot-a-page.md#get-support).
