import path from 'node:path';
import process from 'node:process';
import puppeteer, { type Browser, type Page, TargetType, type WebWorker } from 'puppeteer';
import type { MockApi } from './mockapi';

// Chrome only: Firefox 161 lets no WebDriver (BiDi or geckodriver) script extension pages.
const EXTENSION = path.resolve(import.meta.dirname, '..', 'dist', 'chrome');

const IN_CI = process.env['CI'] === 'true';

// How long to keep resending the start message while the content script loads, and how often.
const START_TIMEOUT_MS = 10_000;
const START_RETRY_MS = 200;

/**
The extension's release build loaded into a fresh browser profile, with the options page and the test page open.
*/
export interface Voran {
  browser: Browser;
  options: Page;
  page: Page;
  /**
  Console errors and uncaught exceptions of both pages and the background service worker.
  */
  errors: string[];
}

function collectPageErrors(page: Page, label: string, errors: string[]): void {
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`[${label}] ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    errors.push(`[${label}] ${String(error)}`);
  });
}

// The service worker validates replies with Zod and makes the API request: CSP or eval failures there
// show up as console errors, browser log entries (CSP violations) or uncaught exceptions.
async function collectWorkerErrors(worker: WebWorker, errors: string[]): Promise<void> {
  worker.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(`[worker] ${message.text()}`);
    }
  });
  worker.client.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
    errors.push(`[worker] ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
  });
  worker.client.on('Log.entryAdded', ({ entry }) => {
    if (entry.level === 'error') {
      errors.push(`[worker] ${entry.text}`);
    }
  });
  await worker.client.send('Log.enable');
}

async function openPages(browser: Browser, mock: MockApi): Promise<Voran> {
  const { id } = await browser.installExtension(EXTENSION);
  const origin = `chrome-extension://${id}`;
  const errors: string[] = [];

  const workerTarget = await browser.waitForTarget(
    (candidate) =>
      candidate.type() === TargetType.SERVICE_WORKER && candidate.url().startsWith(origin),
  );
  const worker = await workerTarget.worker();
  if (worker !== null) {
    await collectWorkerErrors(worker, errors);
  }

  // A fresh install opens the options page by itself (background.ts).
  const optionsTarget = await browser.waitForTarget((candidate) =>
    candidate.url().startsWith(`${origin}/options.html`),
  );
  const options = await optionsTarget.page();
  if (options === null) {
    throw new Error('The options page opened, but Chrome gave no page for it.');
  }
  collectPageErrors(options, 'options', errors);
  // Fields stay disabled until the stored settings load.
  await options.waitForSelector('::-p-aria(Use AI from):enabled');

  // Close the blank start tab, so the options page and the test page are the only tabs.
  const pages = await browser.pages();
  const blank = pages.filter((page) => page.url() === 'about:blank');
  await Promise.all(blank.map(async (page) => page.close()));

  const page = await browser.newPage();
  collectPageErrors(page, 'page', errors);
  await page.goto(mock.pageUrl);
  return { browser, options, page, errors };
}

/**
Starts Chrome with the extension, waits for the options page it opens on install, and opens the test page. API requests go through the mock's proxy; the test page on loopback bypasses it.
*/
export async function launchVoran(mock: MockApi): Promise<Voran> {
  const browser = await puppeteer.launch({
    browser: 'chrome',
    headless: true,
    pipe: true,
    enableExtensions: true,
    acceptInsecureCerts: true,
    // In CI, Chrome's own output goes to the job log, so a crash at startup says why.
    dumpio: IN_CI,
    args: [`--proxy-server=127.0.0.1:${String(mock.port)}`, '--ignore-certificate-errors'],
  });
  try {
    return await openPages(browser, mock);
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/**
Stores settings directly, so a correction does not depend on the options form working.
*/
export async function seedSettings(
  voran: Voran,
  settings: { language: string; apiKey: string },
): Promise<void> {
  await voran.options.evaluate(async (items) => chrome.storage.local.set(items), settings);
}

/**
The collected errors that come from the extension's content security policy, such as a blocked `eval`.
*/
export function policyErrors(voran: Voran): string[] {
  return voran.errors.filter((line) => /content security|unsafe-eval|evalerror/iu.test(line));
}

/**
Selects all text in the test page's textarea and starts a correction the way the context menu does:
a `voran:start` message to the test page's tab, sent from the options page (which has
`chrome.tabs`). Resent while the content script has not loaded yet; any other failure is thrown.
*/
export async function startCorrection(voran: Voran): Promise<void> {
  // A CSS selector, not ::-p-aria: an ARIA query turns on Chrome's accessibility tree for the page,
  // and the correction then started about 60 s late (the content script announces "Checking…").
  const selectionText = await voran.page.$eval('textarea', (textarea) => {
    textarea.focus();
    textarea.select();
    return textarea.value;
  });
  await voran.options.evaluate(
    async (text, timeout, retry) => {
      const message = { type: 'voran:start', selectionText: text };
      const current = await chrome.tabs.getCurrent();
      const tabs = await chrome.tabs.query({});
      const others = tabs.filter((tab) => tab.id !== current?.id);
      const tabId = others[0]?.id;
      if (tabId === undefined || others.length !== 1) {
        throw new Error(
          `Expected one tab besides the options page, found ${String(others.length)}.`,
        );
      }
      const target: number = tabId;
      const deadline = Date.now() + timeout;
      async function send(): Promise<void> {
        try {
          await chrome.tabs.sendMessage(target, message, { frameId: 0 });
        } catch (error) {
          const notLoaded = String(error).includes('Receiving end does not exist');
          // The content script answers nothing, which some Chrome versions report as a closed port.
          if (!notLoaded && String(error).includes('message port closed')) {
            return;
          }
          if (!notLoaded || Date.now() > deadline) {
            throw error;
          }
          await new Promise((resolve) => {
            setTimeout(resolve, retry);
          });
          await send();
        }
      }
      await send();
    },
    selectionText,
    START_TIMEOUT_MS,
    START_RETRY_MS,
  );
  await voran.page.bringToFront();
}

/**
Waits for the Voran dialog to take focus. Release builds close its shadow root, so its content is
out of reach; the focused `<voran-root>` host shows that the modal dialog is open.
*/
export async function dialogOpened(voran: Voran): Promise<void> {
  await voran.page.waitForFunction(
    () => globalThis.document.activeElement?.localName === 'voran-root',
  );
}

/**
Waits for the dialog to close and give focus back to the textarea.
*/
export async function dialogClosed(voran: Voran): Promise<void> {
  await voran.page.waitForFunction(
    () => globalThis.document.activeElement?.localName === 'textarea',
  );
}

/**
The textarea's current text.
*/
export async function textareaValue(voran: Voran): Promise<string> {
  return voran.page.$eval('textarea', (textarea) => textarea.value);
}
