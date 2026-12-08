import { type Mock, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/languages';
import optionsHtml from '../src/options.html?raw';
import type { PermissionsApi } from '../src/permissions';

export const SETTINGS: Settings = { ...DEFAULT_SETTINGS, language: 'English' };

export function hosts(): HTMLElement[] {
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => {
      return node instanceof HTMLElement && node.localName === 'voran-root'
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });
  const found: HTMLElement[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node instanceof HTMLElement) {
      found.push(node);
    }
  }
  return found;
}

export function shadowRoot(): HTMLElement {
  const root = hosts()[0]?.shadowRoot;
  if (!isQueryRoot(root)) {
    throw new Error('modal not mounted');
  }
  return root;
}

function isQueryRoot(root: unknown): root is HTMLElement {
  return root instanceof ShadowRoot;
}

export function stubAriaNotify(): Mock<(announcement: string) => void> {
  const notify = vi.fn<(announcement: string) => void>();
  Object.defineProperty(document, 'ariaNotify', { configurable: true, value: notify });
  return notify;
}

export function unstubAriaNotify(): void {
  Reflect.deleteProperty(document, 'ariaNotify');
}

export function defined<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) {
    throw new TypeError(`expected ${what}`);
  }
  return value;
}

export function textNodeOf(element: Element): Text {
  const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
  if (!(text instanceof Text)) {
    throw new TypeError('element has no text node');
  }
  return text;
}

export interface SystemBlock {
  type: string;
  text: string;
  cache_control?: unknown;
}

export interface SentBody extends Record<string, unknown> {
  system: SystemBlock[];
  tools: { name: string; input_schema: { properties: object; required?: string[] } }[];
}

function isSentBody(value: unknown): value is SentBody {
  return typeof value === 'object' && value !== null;
}

export function sentRequest(
  fetchImpl: typeof fetch,
  call = 0,
): { url: unknown; init: RequestInit; body: SentBody } {
  const [url, init] = vi.mocked(fetchImpl).mock.calls[call] ?? [];
  if (typeof init?.body !== 'string') {
    throw new TypeError('no request with a text body');
  }
  const body: unknown = JSON.parse(init.body);
  if (!isSentBody(body)) {
    throw new TypeError('request body is not an object');
  }
  return { url, init, body };
}

export interface MemoryStorage {
  data: Record<string, unknown>;
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
  remove: (keys: string | string[]) => Promise<void>;
}

export function memoryStorage(initial: Record<string, unknown> = {}): MemoryStorage {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    get: async (keys): Promise<Record<string, unknown>> => {
      const wanted = typeof keys === 'string' ? [keys] : keys;
      return Promise.resolve(
        Object.fromEntries(
          wanted.filter((key) => Object.hasOwn(data, key)).map((key) => [key, data[key]]),
        ),
      );
    },
    set: async (items): Promise<void> => {
      Object.assign(data, items);
      return Promise.resolve();
    },
    remove: async (keys): Promise<void> => {
      const removed = typeof keys === 'string' ? [keys] : keys;
      for (const key of removed) {
        Reflect.deleteProperty(data, key);
      }
      return Promise.resolve();
    },
  };
}

export function fakePermissions(granted: boolean): {
  api: PermissionsApi;
  contains: Mock<PermissionsApi['contains']>;
  request: Mock<PermissionsApi['request']>;
} {
  const contains = vi.fn<PermissionsApi['contains']>(async () => Promise.resolve(granted));
  const request = vi.fn<PermissionsApi['request']>(async () => Promise.resolve(granted));
  return { api: { contains, request }, contains, request };
}

export function mountOptionsPage(): void {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(optionsHtml, 'text/html');
  const nodes = [...parsed.body.children].filter((node) => node.localName !== 'script');
  document.body.replaceChildren(...nodes.map((node) => document.importNode(node, true)));
}
