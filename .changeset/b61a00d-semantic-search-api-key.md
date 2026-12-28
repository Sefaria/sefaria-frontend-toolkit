---
"@sefaria/api-client": minor
---

Repin the corrected OpenAPI input to Sefaria commit `b61a00d2ae715eeecb68d316d48be0c761f656e6`. Add the `ai` namespace with `ai.postKnnSearch` semantic search and its status-specific error validators, and an optional `apiKey` client option that sends Sefaria's `x-api-key` header. Validate the gateway's shared JSON 403 `ApiKeyError` on every operation, including the PNG image operation. Keyed GET responses remain cacheable under a cache key that includes the API key. A per-request `Headers` object now replaces default headers on POST operations as it already did on GET, and Fetch header pairs or a `Headers` object from another window now replace them on both.

Breaking: `related.getRelated` now returns the related bundle with required `links` and `sheets` or a `CoreErrorResponse`, and its links keep collection-sheet `isSheet` fields. Collection-sheet links from `related.getRelated` and `related.getLinks` now carry the full sheet-summary type and require `_id`, a string `id`, `type: "sheet"`, `anchorRef`, `anchorRefExpanded`, a string or null `dateCreated`, and a numeric `combined_score`. `SheetsJSON.via` is now an integer, a string, or null. Operation error types now include the shared 403 payload.
