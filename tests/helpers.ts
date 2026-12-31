import { type Mock, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from '../src/languages';
import optionsHtml from '../src/options.html?raw';
import type { PermissionsApi } from '../src/permissions';

/**
Settings for tests that need a complete set: the defaults plus a text language, which has none.
*/
export const SETTINGS: Settings = { ...DEFAULT_SETTINGS, language: 'English' };

/**
Every mounted `<voran-root>` host. The host sits outside any role tree, so it is found by tag with a
tree walk rather than a selector.
*/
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

/**
The shadow root of the mounted `<voran-root>` host, typed as an element because Testing Library's
`within` only accepts HTMLElement although its queries work on any query root.
*/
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

/**
Gives `document` an `ariaNotify` mock, as in browsers that have it. Undo with `unstubAriaNotify`.
*/
export function stubAriaNotify(): Mock<(announcement: string) => void> {
  const notify = vi.fn<(announcement: string) => void>();
  Object.defineProperty(document, 'ariaNotify', { configurable: true, value: notify });
  return notify;
}

export function unstubAriaNotify(): void {
  Reflect.deleteProperty(document, 'ariaNotify');
}

/**
Gives the pending pill a 120 x 40 box. Stubbed on the prototype, because `showPending` creates and
measures the pill in one call. Undo with `vi.restoreAllMocks()`. Spy on single elements before
calling this: `vi.spyOn` on an element that inherits a mock returns the shared mock.
*/
export function stubPillBox(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 120, 40),
  );
}

/**
The first text node inside an element. Ranges need text nodes, which Testing Library does not query.
*/
/**
Narrows a value that a test expects to exist; throws with the given description when it does not.
*/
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

/**
The parts of a JSON request body that tests read. `system` and `tools` exist in the bodies of the
tests that read them.
*/
export interface SentBody extends Record<string, unknown> {
  system: SystemBlock[];
  tools: { name: string; input_schema: { properties: object; required?: string[] } }[];
}

function isSentBody(value: unknown): value is SentBody {
  return typeof value === 'object' && value !== null;
}

/**
The URL, options and parsed JSON body of one call to a mocked `fetch`.
*/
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

/**
An in-memory stand-in for `chrome.storage.StorageArea`. `data` exposes what was written.
*/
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

/**
A `PermissionsApi` that grants or refuses every check and request, with the mocks to inspect.
*/
export function fakePermissions(granted: boolean): {
  api: PermissionsApi;
  contains: Mock<PermissionsApi['contains']>;
  request: Mock<PermissionsApi['request']>;
} {
  const contains = vi.fn<PermissionsApi['contains']>(async () => Promise.resolve(granted));
  const request = vi.fn<PermissionsApi['request']>(async () => Promise.resolve(granted));
  return { api: { contains, request }, contains, request };
}

/**
Puts the body of `src/options.html` into the document, without its script, as the options page
tests need the real markup. Built from parsed nodes because `innerHTML` is not allowed.
*/
export function mountOptionsPage(): void {
  const parser = new DOMParser();
  const parsed = parser.parseFromString(optionsHtml, 'text/html');
  const nodes = [...parsed.body.children].filter((node) => node.localName !== 'script');
  document.body.replaceChildren(...nodes.map((node) => document.importNode(node, true)));
}
