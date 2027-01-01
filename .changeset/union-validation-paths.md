---
"@sefaria/api-client": minor
---

Report nested JSON paths for union validation failures. When no union alternative matches, the `invalid_union` issue is now followed by the issues of each attempt that failed below the union's own value, with paths joined to the union's path. Each of those issues carries a new optional `unionBranches` field, exported as `UnionBranch`, naming the union and attempt it came from. Attempts rejected only for the value's JSON type are omitted, and non-union issues are unchanged.
