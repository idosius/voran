import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import {
  type IncomingHttpHeaders,
  type IncomingMessage,
  type Server,
  type ServerResponse,
  createServer,
} from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { type AddressInfo, connect } from 'node:net';
import type { Duplex } from 'node:stream';
import { text as readBody } from 'node:stream/consumers';
import { tmpdir } from 'node:os';
import path from 'node:path';

const API_HOST = 'api.anthropic.com';
const HTTPS_PORT = 443;
const MESSAGES_PATH = '/v1/messages';
const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_NOT_FOUND = 404;
const HTTP_SERVER_ERROR = 500;

const PAGE = `<!doctype html>
<html lang="de">
<title>Voran smoke test</title>
<textarea aria-label="Text" cols="60">Die Kinder spielt im Garten.</textarea>
</html>`;

export interface ApiRequest {
  headers: IncomingHttpHeaders;
  body: unknown;
}

export interface MockApi {
  port: number;
  pageUrl: string;
  requests: ApiRequest[];
  events: string[];
  reply: (...bodies: unknown[]) => void;
  close: () => Promise<void>;
}

function makeCertificate(dir: string): { cert: Buffer; key: Buffer } {
  const keyPath = path.join(dir, 'key');
  const certPath = path.join(dir, 'cert');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      `/CN=${API_HOST}`,
      '-addext',
      `subjectAltName=DNS:${API_HOST}`,
      '-keyout',
      keyPath,
      '-out',
      certPath,
    ],
    { stdio: 'ignore' },
  );
  return { cert: readFileSync(certPath), key: readFileSync(keyPath) };
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The server is not listening on a TCP port.');
  }
  return address.port;
}

async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
}

export async function startMockApi(): Promise<MockApi> {
  const dir = mkdtempSync(path.join(tmpdir(), 'voran-e2e-'));
  const requests: ApiRequest[] = [];
  const events: string[] = [];
  function note(event: string): void {
    const elapsed = Math.round(performance.now());
    events.push(`${String(elapsed)} ms ${event}`);
  }
  const queue: unknown[] = [];
  let next = 0;

  const api = createHttpsServer(makeCertificate(dir), (request, response) => {
    note(`api ${request.method ?? '?'} ${request.url ?? '?'}`);
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': 'POST, GET, OPTIONS',
    };
    if (request.method === 'OPTIONS') {
      response.writeHead(HTTP_NO_CONTENT, cors).end();
      return;
    }
    if (request.method !== 'POST' || request.url !== MESSAGES_PATH) {
      response.writeHead(HTTP_NOT_FOUND, cors).end();
      return;
    }
    void readBody(request)
      .then((text) => {
        requests.push({ headers: request.headers, body: parseJson(text) });
        const body = queue[next];
        next += 1;
        note(`api answers ${body === undefined ? 'HTTP 500 (nothing queued)' : 'a queued reply'}`);
        if (body === undefined) {
          response
            .writeHead(HTTP_SERVER_ERROR, { ...cors, 'content-type': 'application/json' })
            .end(JSON.stringify({ type: 'error', error: { message: 'No mock reply queued.' } }));
          return;
        }
        response
          .writeHead(HTTP_OK, { ...cors, 'content-type': 'application/json' })
          .end(JSON.stringify(body));
      })
      .catch(() => {
        note('api request aborted');
        response.destroy();
      });
  });
  const apiPort = await listen(api);

  const proxy = createServer((request: IncomingMessage, response: ServerResponse) => {
    note(`http ${request.method ?? '?'} ${request.url ?? '?'}`);
    if (request.url === '/page.html') {
      response.writeHead(HTTP_OK, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE);
      return;
    }
    response.writeHead(HTTP_NOT_FOUND).end();
  });
  proxy.on('connect', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    socket.on('error', () => {
      socket.destroy();
    });
    note(`proxy CONNECT ${request.url ?? '?'}`);
    if (request.url !== `${API_HOST}:${String(HTTPS_PORT)}`) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = connect(apiPort, '127.0.0.1', () => {
      socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    upstream.on('error', () => {
      socket.destroy();
    });
  });
  const port = await listen(proxy);

  return {
    port,
    pageUrl: `http://127.0.0.1:${String(port)}/page.html`,
    requests,
    events,
    reply: (...bodies: unknown[]): void => {
      queue.push(...bodies);
    },
    close: async (): Promise<void> => {
      await Promise.all([closeServer(proxy), closeServer(api)]);
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
