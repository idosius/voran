# 4. Zod Mini, imported only through src/zod.ts

Date: 2026-12-08. Status: accepted. Files: `src/zod.ts`, `src/messages.ts`, `eslint.config.js`.

- Zod otherwise probes for `new Function` to compile faster parsers. Extension pages and content scripts forbid eval, so the probe would only log CSP violations. `src/zod.ts` turns on jitless mode; its module body runs before any importer, so before any schema parses. Everything imports Zod from there, never from `zod` (enforced by lint).
- Zod Mini: the functional, tree-shakable API, a fraction of classic Zod's size. `content.js` runs in every frame, so its size matters. It is imported as a namespace (`import * as z from './zod'`), because only that form lets esbuild drop unused code such as Zod's error message locales; `import { z }` keeps all of Zod.
- Data from storage, messages and API replies is validated with Zod schemas, not hand-written guards.
- Segment shapes in `messages.ts` are kept plain because they are also the source of the tool JSON Schema. A value with an `original` key must be a complete correction: it is never read as an unchanged piece (an unchanged piece has no `original` key at all, not even `original: undefined`). Unknown keys are dropped.
