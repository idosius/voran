import { vi } from 'vitest';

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
The first text node inside an element. Ranges need text nodes, which Testing Library does not query.
*/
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
