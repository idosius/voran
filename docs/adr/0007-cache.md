# 7. Result cache

Date: 2026-12-08. Status: accepted. Files: `src/cache.ts`, `src/background.ts`.

- Stored in `chrome.storage.session`: it outlives the service worker, which Chrome stops when idle, and is cleared when the browser closes.
- The model and settings are part of the key: a change to either must not serve an old answer.
- Entries are validated one by one, so a single unreadable entry does not discard the rest.
- Concurrent calls for the same text share one computation. Failures are not cached.
- After a correction the fixed text is also stored as already correct, so checking it again right after applying costs no request.
