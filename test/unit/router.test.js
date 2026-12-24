import { createServer, request as nodeRequest } from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BODY_LIMIT } from '../../server/body.js';
import { HttpError } from '../../server/errors.js';
import { toNodeListener } from '../../server/node-adapter.js';
import { createRouter } from '../../server/router.js';

const logError = vi.fn();
const { route, handle } = createRouter({ logError });
route('GET', '/api/agents/:id', ({ params }) => params);
route('DELETE', '/api/agents/:id', () => new Response(null, { status: 204 }));
route('POST', '/api/echo', ({ json }) => json());
route('GET', '/api/amount', () => ({ amount: 5n }));
route('GET', '/api/away', () => Response.redirect('http://localhost/elsewhere'));
route('GET', '/api/teapot', () => {
  throw new HttpError(418, 'teapot', 'I am a teapot.', { 'x-pot': 'yes' });
});
route('GET', '/api/broken', () => {
  throw new Error('password=hunter2 at /secret/file.js');
});

/** @param {string} path @param {RequestInit} [init] */
const send = (path, init) => handle(new Request(`http://localhost${path}`, init));
/** @param {BodyInit} body @param {string} [type] */
const post = (body, type = 'application/json') =>
  send('/api/echo', { method: 'POST', body, headers: { 'content-type': type } });
/** @param {Response} response @param {number} status @param {string} code */
async function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.headers.get('content-type')).toMatch('application/json');
  const body = await response.json();
  expect(body).toEqual({
    error: { code, message: expect.any(String), requestId: response.headers.get('x-request-id') },
  });
  return body.error;
}

describe('routes', () => {
  it('reads path parameters', async () => {
    const response = await send('/api/agents/a%20b?x=1');
    expect(await response.json()).toEqual({ id: 'a b' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('answers unknown paths, methods and broken paths with JSON errors', async () => {
    await expectError(await send('/api/nothing'), 404, 'not_found');
    await expectError(await send('/api/agents/'), 404, 'not_found');
    await expectError(await send('/api/agents/1/more'), 404, 'not_found');
    await expectError(await send('/api/agents/%E0%A4%A'), 400, 'invalid_path');
    const response = await send('/api/agents/1', { method: 'PUT' });
    expect(response.headers.get('allow')).toBe('GET, HEAD, DELETE');
    await expectError(response, 405, 'method_not_allowed');
  });

  it('answers HEAD like GET without a body', async () => {
    const response = await send('/api/agents/1', { method: 'HEAD' });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('');
  });

  it('sends BigInt as text and lets handlers return their own response', async () => {
    expect(await (await send('/api/amount')).json()).toEqual({ amount: '5' });
    expect((await send('/api/agents/1', { method: 'DELETE' })).status).toBe(204);
    const away = await send('/api/away');
    expect(away.headers.get('location')).toBe('http://localhost/elsewhere');
    expect(away.headers.get('x-request-id')).toBeTruthy();
  });

  it('gives every request its own id', async () => {
    const ids = await Promise.all(
      [1, 2].map(async () => (await send('/x')).headers.get('x-request-id')),
    );
    expect(new Set(ids).size).toBe(2);
  });
});

describe('errors', () => {
  it('passes on an error that was written for the visitor', async () => {
    const response = await send('/api/teapot');
    expect(response.headers.get('x-pot')).toBe('yes');
    expect((await expectError(response, 418, 'teapot')).message).toBe('I am a teapot.');
  });

  it('hides everything about an unexpected error, but logs it with the request id', async () => {
    const response = await send('/api/broken');
    const text = await response.clone().text();
    expect(text).not.toMatch(/hunter2|secret|stack|\.js/);
    const { requestId } = await expectError(response, 500, 'internal');
    expect(logError).toHaveBeenCalledWith(expect.objectContaining({ requestId, method: 'GET' }));
  });
});

describe('bodies', () => {
  it('reads JSON up to exactly 64 KB', async () => {
    const text = JSON.stringify('x'.repeat(BODY_LIMIT - 2));
    expect(text).toHaveLength(BODY_LIMIT);
    expect((await post(text)).status).toBe(200);
    await expectError(await post(`${text} `), 413, 'body_too_large');
  });

  it('stops reading a body without an announced length', async () => {
    let sent = 0;
    const endless = new ReadableStream({
      pull(controller) {
        sent += 1024;
        controller.enqueue(new Uint8Array(1024).fill(32));
      },
    });
    const headers = { 'content-type': 'application/json' };
    /** @type {RequestInit & { duplex: 'half' }} */
    const init = { method: 'POST', body: endless, headers, duplex: 'half' };
    await expectError(await send('/api/echo', init), 413, 'body_too_large');
    expect(sent).toBeLessThan(BODY_LIMIT + 8 * 1024);
  });

  it('refuses other types and broken JSON', async () => {
    await expectError(await post('a=1', 'text/plain'), 415, 'unsupported_media_type');
    await expectError(await post('{"a":'), 400, 'invalid_json');
    await expectError(await post(''), 400, 'invalid_json');
    expect((await post('{"a":1}', 'application/json; charset=utf-8')).status).toBe(200);
  });
});

describe('the Node adapter', () => {
  const server = createServer(toNodeListener(handle, 'http://127.0.0.1'));
  let port = 0;
  beforeAll(async () => {
    await new Promise((done) => server.listen(0, '127.0.0.1', () => done(null)));
    port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it('carries requests and answers both ways', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/echo`, {
      method: 'POST',
      body: '{"a":[1]}',
      headers: { 'content-type': 'application/json' },
    });
    expect(await response.json()).toEqual({ a: [1] });
  });

  it('answers 413 to a body that is too large', async () => {
    const response = await fetch(`http://127.0.0.1:${port}/api/echo`, {
      method: 'POST',
      body: 'x'.repeat(BODY_LIMIT * 4),
      headers: { 'content-type': 'application/json' },
    });
    await expectError(response, 413, 'body_too_large');
  });

  it('does not let the path choose the host', async () => {
    const status = await new Promise((resolve, reject) => {
      const outgoing = nodeRequest({ port, host: '127.0.0.1', path: '//elsewhere/api/amount' });
      outgoing.on('response', (response) => resolve(response.resume().statusCode));
      outgoing.on('error', reject).end();
    });
    expect(status).toBe(404);
  });
});
