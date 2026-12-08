import path from 'node:path';
import process from 'node:process';
import puppeteer, { type Browser, type Page, TargetType, type WebWorker } from 'puppeteer';
import type { MockApi } from './mockapi';

const EXTENSION = path.resolve(import.meta.dirname, '..', 'dist', 'chrome');

const IN_CI = process.env['CI'] === 'true';

const START_TIMEOUT_MS = 10_000;
const START_RETRY_MS = 200;

export interface Voran {
  browser: Browser;
  options: Page;
  page: Page;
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

  const optionsTarget = await browser.waitForTarget((candidate) =>
    candidate.url().startsWith(`${origin}/options.html`),
  );
  const options = await optionsTarget.page();
  if (options === null) {
    throw new Error('The options page opened, but Chrome gave no page for it.');
  }
  collectPageErrors(options, 'options', errors);
  await options.waitForSelector('::-p-aria(Use AI from):enabled');

  const pages = await browser.pages();
  const blank = pages.filter((page) => page.url() === 'about:blank');
  await Promise.all(blank.map(async (page) => page.close()));

  const page = await browser.newPage();
  collectPageErrors(page, 'page', errors);
  await page.goto(mock.pageUrl);
  return { browser, options, page, errors };
}

export async function launchVoran(mock: MockApi): Promise<Voran> {
  const browser = await puppeteer.launch({
    browser: 'chrome',
    headless: true,
    pipe: true,
    enableExtensions: true,
    acceptInsecureCerts: true,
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

export async function startCorrection(voran: Voran): Promise<void> {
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

export async function dialogOpened(voran: Voran): Promise<void> {
  await voran.page.waitForFunction(
    () => globalThis.document.activeElement?.localName === 'voran-root',
  );
}

export async function dialogClosed(voran: Voran): Promise<void> {
  await voran.page.waitForFunction(
    () => globalThis.document.activeElement?.localName === 'textarea',
  );
}

export async function textareaValue(voran: Voran): Promise<string> {
  return voran.page.$eval('textarea', (textarea) => textarea.value);
}
