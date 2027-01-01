---
"@sefaria/web-components": patch
---

Text Segment, Bilingual Segment and Source Card now show "This content couldn't be loaded." when the `data` you supply is invalid or can't be displayed. They used to show raw validation output to visitors. The browser console now names the element and what failed, such as `/versions`. No error event fires, and `status` is still `error`. Invalid language, edition and fallback settings keep their own messages.
