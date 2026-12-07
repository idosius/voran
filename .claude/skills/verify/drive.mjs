import { chromium } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const EXT = path.resolve(process.argv[2] ?? 'dist/chrome');
const OUT = path.resolve(process.argv[3] ?? '.');
const log = (...a) => console.log('»', ...a);

const userDir = mkdtempSync(path.join(tmpdir(), 'voran-'));
const ctx = await chromium.launchPersistentContext(userDir, {
  channel: 'chromium',
  headless: true,
  viewport: { width: 900, height: 600 },
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});

const consoleLines = [];
const watch = (p, name) =>
  p.on('console', (m) => consoleLines.push(`[${name}] ${m.type()}: ${m.text()}`));

let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
sw.on('console', (m) => consoleLines.push(`[sw] ${m.type()}: ${m.text()}`));
const extId = new URL(sw.url()).host;
log('extension id', extId);

// Mocked Anthropic API. Queue of replies; every request counted.
const apiCalls = [];
let replies = [];
await ctx.route('https://api.anthropic.com/**', async (route) => {
  apiCalls.push(route.request().postDataJSON());
  const body = replies.shift() ?? { stop_reason: 'end_turn', content: [] };
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
});

// Test page with a textarea.
await ctx.route('https://voran.test/**', (route) =>
  route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>t</title><textarea id="t" aria-label="Text" cols="60">Die Kinder spielt im Garten.</textarea>',
  }),
);

// ---- 1. Garbage in storage, then the options page.
await sw.evaluate(() =>
  chrome.storage.local.set({
    language: 'Klingon',
    reasonLanguage: 42,
    provider: 'bogus',
    apiKey: 123,
  }),
);
// Close the first-run options tab if one opened.
for (const p of ctx.pages()) if (p.url().includes('options.html')) await p.close();
const opts = await ctx.newPage();
watch(opts, 'options');
await opts.goto(`chrome-extension://${extId}/options.html`);
await opts.waitForTimeout(500);
log(
  'options with garbage storage:',
  JSON.stringify({
    provider: await opts.locator('#provider').inputValue(),
    language: await opts.locator('#language').inputValue(),
    languageError: (await opts.locator('#languageError').isVisible())
      ? await opts.locator('#languageError').textContent()
      : null,
    reasonLanguage: await opts.locator('#reasonLanguage').inputValue(),
    apiKey: await opts.locator('#apiKey').inputValue(),
  }),
);
await opts.screenshot({ path: `${OUT}/1-options-garbage.png` });

// Fill through the UI.
await opts.locator('#language').fill('German');
await opts.locator('#language').press('Enter');
await opts.locator('#language').blur();
await opts.locator('#apiKey').fill('sk-ant-test-key');
await opts.locator('#apiKey').blur();
await opts.waitForTimeout(800);
log(
  'stored after UI fill:',
  JSON.stringify(await sw.evaluate(() => chrome.storage.local.get(null))),
);

// ---- Helper: start a correction in the test page like the context menu does.
const page = await ctx.newPage();
watch(page, 'page');
await page.goto('https://voran.test/');
await page.locator('#t').selectText();
async function start(message) {
  return sw.evaluate(async (msg) => {
    const results = [];
    for (const tab of await chrome.tabs.query({})) {
      try {
        await chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 });
        results.push('sent');
      } catch (e) {
        results.push('no receiver');
      }
    }
    return results.join(',');
  }, message);
}
const dialog = page.getByRole('dialog', { name: 'Voran' });

// ---- 2. Happy path: reply WITHOUT stop_reason (the Zod .optional() regression), one correction.
replies = [
  {
    content: [
      {
        type: 'tool_use',
        name: 'submit_correction',
        input: {
          segments: [
            { text: 'Die Kinder ' },
            { original: 'spielt', fixed: 'spielen', reason: 'Plural' },
            { text: ' im Garten.' },
          ],
        },
      },
    ],
  },
];
log(
  'start (valid):',
  await start({ type: 'voran:start', selectionText: 'Die Kinder spielt im Garten.' }),
);
await dialog.waitFor({ timeout: 5000 });
log('dialog text:', JSON.stringify(await dialog.innerText()));
log(
  'correction group:',
  await page.getByRole('group', { name: /Correction: spielt → spielen/ }).count(),
);
await page.screenshot({ path: `${OUT}/2-diff.png` });
log('tool schema sent:', JSON.stringify(apiCalls[0]?.tools?.[0]?.input_schema));
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
log('textarea after Enter:', JSON.stringify(await page.locator('#t').inputValue()));
log('api calls so far:', apiCalls.length);

// ---- 3. Probe: cache. Same text again -> no new API call.
await page.locator('#t').fill('Die Kinder spielt im Garten.');
await page.locator('#t').selectText();
await start({ type: 'voran:start', selectionText: 'Die Kinder spielt im Garten.' });
await dialog.waitFor({ timeout: 5000 });
log(
  'cache: api calls after repeat:',
  apiCalls.length,
  '| cache entries:',
  JSON.stringify(
    await sw.evaluate(
      async () => ((await chrome.storage.session.get('fixCache')).fixCache ?? []).length,
    ),
  ),
);
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// ---- 4. Probe: malformed start messages -> content script ignores them.
for (const bad of [
  { type: 'voran:start' },
  { type: 'voran:start', selectionText: 5 },
  'voran:start',
]) {
  const before = apiCalls.length;
  const r = await start(bad);
  await page.waitForTimeout(400);
  log(
    'malformed start',
    JSON.stringify(bad),
    '->',
    r,
    '| dialog visible:',
    await dialog.isVisible(),
    '| status/pill text:',
    JSON.stringify(
      await page
        .getByRole('status')
        .allInnerTexts()
        .catch(() => []),
    ),
    '| api calls +',
    apiCalls.length - before,
  );
}

// ---- 5. Probe: mixed segment {text, original} from the model -> rejected (Unexpected response).
await page.locator('#t').fill('Ich habe ein Hund.');
await page.locator('#t').selectText();
const mixed = {
  content: [
    {
      type: 'tool_use',
      name: 'submit_correction',
      input: { segments: [{ text: 'Ich habe ein Hund.', original: 'ein' }] },
    },
  ],
  stop_reason: 'tool_use',
};
replies = [mixed, mixed];
await start({ type: 'voran:start', selectionText: 'Ich habe ein Hund.' });
await dialog.waitFor({ timeout: 5000 });
log('mixed segment ->', JSON.stringify(await dialog.innerText()));
await page.screenshot({ path: `${OUT}/5-mixed.png` });
await page.keyboard.press('Escape');

// ---- 6. Probe: malformed background requests sent from an extension page.
const bg = await opts.evaluate(async () => {
  const out = {};
  for (const [name, msg] of Object.entries({
    missingText: { type: 'voran:fix' },
    numberText: { type: 'voran:fix', text: 1 },
    unknownType: { type: 'nope' },
    valid: { type: 'voran:fix', text: 'Hallo Welt' },
  })) {
    try {
      out[name] = JSON.stringify(await chrome.runtime.sendMessage(msg)) ?? 'undefined';
    } catch (e) {
      out[name] = `error: ${e.message}`;
    }
  }
  return out;
});
log('background requests:', JSON.stringify(bg));

// ---- 7. Probe: settings invalid at fix time -> needsOptions error in page.
await sw.evaluate(() => chrome.storage.local.set({ language: 'Klingon' }));
await page.locator('#t').fill('Noch ein Text.');
await page.locator('#t').selectText();
await start({ type: 'voran:start', selectionText: 'Noch ein Text.' });
await dialog.waitFor({ timeout: 5000 });
log('unknown stored language ->', JSON.stringify(await dialog.innerText()));
await page.keyboard.press('Escape');

// ---- 8. Probe: background answers voran:fix with garbage -> content shows the reload error.
await sw.evaluate(() => chrome.storage.local.set({ language: 'German' }));
await sw.evaluate(() => {
  chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
    if (msg?.type === 'voran:fix') sendResponse({ bogus: true });
  });
});
await page.locator('#t').fill('Ganz anderer Text.');
await page.locator('#t').selectText();
await start({ type: 'voran:start', selectionText: 'Ganz anderer Text.' });
await dialog.waitFor({ timeout: 5000 });
log('garbage FixResponse ->', JSON.stringify(await dialog.innerText()));
await page.screenshot({ path: `${OUT}/8-garbage-response.png` });
await page.keyboard.press('Escape');

console.log('\n--- console lines ---');
for (const l of consoleLines) console.log(l);
console.log(
  'CSP/eval lines:',
  consoleLines.filter((l) => /content security|unsafe-eval|EvalError/i.test(l)).length,
);
await ctx.close();
