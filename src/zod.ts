import { config } from 'zod/mini';

// Zod otherwise probes for `new Function` to compile faster parsers. Extension pages and content
// scripts forbid eval, so the probe would only log CSP violations. Import Zod from here, never from
// 'zod': this module body runs before any importer, so before any schema parses.
config({ jitless: true });

// Zod Mini: the functional, tree-shakable API, a fraction of classic Zod's size. content.js runs in
// every frame, so its size matters. Imported as a namespace (`import * as z from './zod'`) so the
// bundler drops what is unused, such as Zod's error message locales.
export * from 'zod/mini';
