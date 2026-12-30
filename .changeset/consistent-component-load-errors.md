---
"@sefaria/web-components": patch
---

All five elements now fire their existing error event on failed API loads. Pages that listen for these events will see new events in cases that used to be silent: documented 400 and 404 text responses, Reader connections failures, and links responses that contain an error despite HTTP 200. Events keep `error` and `sref` and add the HTTP status, original JSON body and key status when available. Diagnostics such as `origin_not_allowed` are available to developers without showing raw 403 or 400 messages to visitors. Failed reloads can retain content for the same reference, and a successful load with an ignored API key warns once per page.
