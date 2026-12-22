---
"@sefaria/api-client": patch
---

Repin the corrected OpenAPI input to Sefaria commit `600539531ebeb0ee6c990c3e8c8025a2de6edeb2`. Semantic-search linked refs now accept `text_source: "omitted_search_time_budget"`, which Sefaria returns when a request runs out of time before it can search a long linked text.
