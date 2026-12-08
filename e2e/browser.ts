import path from 'node:path';
import process from 'node:process';
import puppeteer, { type Browser, type Page } from 'puppeteer';
import type { MockApi } from './mockapi';

// Chrome only: Firefox 161 lets no WebDriver (BiDi or geckodriver) script extension pages.
const EXTENSION = path.resolve(import.meta.dirname, '..', 'dist', 'chrome');

const IN_CI = process.env['CI'] === 'true';

/**
The extension's release build loaded into a fresh browser profile, with the options page and the test page open.
*/
export interface Voran {
  browser: Browser;
  options: Page;
  page: Page;
  /**
  Console errors and uncaught exceptions of both pages. Not the background service worker: with Puppeteer attached to it, its API request waited until the test had timed out.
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

async function openPages(browser: Browser, mock: MockApi): Promise<Voran> {
  const { id } = await browser.installExtension(EXTENSION);
  const origin = `chrome-extension://${id}`;
  const errors: string[] = [];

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
Selects all text in the test page's textarea and starts a correction the way the context menu does:
a `voran:start` message to every tab, sent from the options page (which has `chrome.tabs`). Tabs
without the content script, such as the options page itself, reject it.
*/
export async function startCorrection(voran: Voran): Promise<void> {
  // A CSS selector, not ::-p-aria: an ARIA query turns on Chrome's accessibility tree for the page,
  // and the correction then started about 60 s late (the content script announces "Checking…").
  const selectionText = await voran.page.$eval('textarea', (textarea) => {
    textarea.focus();
    textarea.select();
    return textarea.value;
  });
  await voran.options.evaluate(async (text) => {
    const message = { type: 'voran:start', selectionText: text };
    const tabs = await chrome.tabs.query({});
    await Promise.allSettled(
      tabs.map(async (tab): Promise<unknown> => {
        return tab.id === undefined
          ? undefined
          : chrome.tabs.sendMessage<typeof message, unknown>(tab.id, message, { frameId: 0 });
      }),
    );
  }, selectionText);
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
