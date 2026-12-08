import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type Voran,
  dialogClosed,
  dialogOpened,
  launchVoran,
  startCorrection,
  textareaValue,
} from './browser';
import { type MockApi, startMockApi } from './mockapi';

const ORIGINAL = 'Die Kinder spielt im Garten.';
const CORRECTED = 'Die Kinder spielen im Garten.';
const API_KEY = 'sk-ant-e2e';
const RESULTS = path.resolve(import.meta.dirname, '..', 'e2e-results');

// A Messages API reply that corrects one word through the submit_correction tool.
const CORRECTION_REPLY = {
  stop_reason: 'tool_use',
  content: [
    {
      type: 'tool_use',
      id: 'toolu_e2e',
      name: 'submit_correction',
      input: {
        segments: [
          { text: 'Die Kinder ' },
          { original: 'spielt', fixed: 'spielen', reason: 'Plural subject.' },
          { text: ' im Garten.' },
        ],
      },
    },
  ],
};

describe('voran in Chrome', () => {
  let mock: MockApi | undefined;
  let voran: Voran | undefined;

  function running(): { mock: MockApi; voran: Voran } {
    if (mock === undefined || voran === undefined) {
      throw new Error('The browser did not start.');
    }
    return { mock, voran };
  }

  beforeAll(async () => {
    mock = await startMockApi();
    voran = await launchVoran(mock);
  });

  afterEach(async (context) => {
    if (voran === undefined || context.task.result?.state !== 'fail') {
      return;
    }
    // Saved for the CI artifact: what the page showed and what the browser logged.
    await mkdir(RESULTS, { recursive: true });
    const base = path.join(RESULTS, context.task.name.replaceAll(/\W+/gu, '-'));
    await voran.page.screenshot({ path: `${base}.png` });
    await writeFile(
      `${base}.log`,
      [
        '# Browser errors',
        ...voran.errors,
        '# Proxy and mock API',
        ...(mock?.events ?? []),
        `# Correction requests: ${String(mock?.requests.length ?? 0)}`,
      ].join('\n'),
    );
  });

  afterAll(async () => {
    const closing = voran?.browser.close();
    try {
      await closing;
    } finally {
      await mock?.close();
    }
  });

  it('saves settings typed on the options page', async () => {
    const { options } = running().voran;
    await options.bringToFront();
    await options.locator('::-p-aria(Language you write in)').fill('German');
    await options.keyboard.press('Enter');
    await options.locator('::-p-aria(Your Anthropic API key)').fill(API_KEY);
    await options.keyboard.press('Tab');
    await options.waitForFunction(
      async (key) => {
        const stored = await chrome.storage.local.get(['language', 'apiKey']);
        return stored['language'] === 'German' && stored['apiKey'] === key;
      },
      {},
      API_KEY,
    );
    const stored = await options.evaluate(async () =>
      chrome.storage.local.get(['language', 'apiKey']),
    );

    expect(stored).toStrictEqual({ language: 'German', apiKey: API_KEY });
  });

  it('applies a correction with Enter', async () => {
    const run = running();
    run.mock.reply(CORRECTION_REPLY);
    await startCorrection(run.voran);
    await dialogOpened(run.voran);
    await run.voran.page.keyboard.press('Enter');
    await run.voran.page.waitForFunction(
      (text) => globalThis.document.querySelector('textarea')?.value === text,
      {},
      CORRECTED,
    );

    await expect(textareaValue(run.voran)).resolves.toBe(CORRECTED);
    expect(run.mock.requests).toHaveLength(1);
    expect(run.mock.requests[0]?.headers['x-api-key']).toBe(API_KEY);
    expect(JSON.stringify(run.mock.requests[0]?.body)).toContain('submit_correction');
  });

  it('keeps the text on Escape and answers a repeat from the cache', async () => {
    const run = running();
    await run.voran.page.$eval(
      'textarea',
      (textarea, text) => {
        textarea.value = text;
      },
      ORIGINAL,
    );
    await startCorrection(run.voran);
    await dialogOpened(run.voran);
    await run.voran.page.keyboard.press('Escape');
    await dialogClosed(run.voran);

    await expect(textareaValue(run.voran)).resolves.toBe(ORIGINAL);
    expect(run.mock.requests).toHaveLength(1);
  });

  it('logs no CSP or eval errors', () => {
    const { errors } = running().voran;

    expect(
      errors.filter((line) => /content security|unsafe-eval|evalerror/iu.test(line)),
    ).toStrictEqual([]);
  });
});
