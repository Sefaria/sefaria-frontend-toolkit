---
"@sefaria/web-components": minor
---

Export `createSefariaClient` from the self-contained browser module `sefaria-elements.js`, so a script-tag page can give the components a client with its own options, such as an API key. The npm package's exports don't change. Components still reject clients from the separate `sefaria-api-client.js` file.
