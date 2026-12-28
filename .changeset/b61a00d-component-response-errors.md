---
"@sefaria/web-components": minor
---

Add `SefariaResponseError`, exported from the package root and `@sefaria/web-components/data-source`. When a client or host loader returns a documented error that a component doesn't render, such as a 403 for an API key limited to another website, the element's error event now carries a `SefariaResponseError` with the status, the validated body (including Sefaria's `code` and `help` link), and the original `Response` for client requests. Before, these failures became generic errors that dropped those details. A Reader source failure keeps the original error as its `cause`, and a `SefariaResponseError` is classified as `source-http`.
