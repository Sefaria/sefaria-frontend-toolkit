---
"@sefaria/api-client": patch
---

Repin the corrected OpenAPI input to Sefaria commit `ea376605e7d9bf636dd76bd0e6a0a952101f2b0c`. Sefaria's links endpoint now defaults `with_text` to `0`, and with `with_text=1` it returns the documented 400 `{ error, ref }` for any ref above section level or spanning more than one section, not only a whole book. The client's links error type is unchanged; its description now names the wider condition.
