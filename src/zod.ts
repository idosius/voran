import { config } from 'zod';

// Zod otherwise probes for `new Function` to compile faster parsers. Extension pages and content
// scripts forbid eval, so the probe would only log CSP violations. Import Zod from here, never from
// 'zod': this module body runs before any importer, so before any schema parses.
config({ jitless: true });

// Re-exported as named exports and imported as a namespace (`import * as z from './zod'`), so the
// bundler drops what is unused, such as Zod's error message locales. `import { z } from 'zod'`
// would keep all of them.
export * from 'zod';
