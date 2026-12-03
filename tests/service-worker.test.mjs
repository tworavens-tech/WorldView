import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
function setup(fetcher = async () => new Response('fresh', { headers: { 'content-type': 'text/plain' } })) {
  const handlers = {}, stored = new Map(), deleted = [], requests = [];
  const cache = { match: async key => stored.get(typeof key === 'string' ? key : key.url),
    put: async (key, value) => stored.set(typeof key === 'string' ? key : key.url, value), addAll: async () => {} };
  vm.runInNewContext(source, {
    URL, Request, Response, Promise,
    self: { location: { origin: 'http://localhost:3001' },
      addEventListener: (name, handler) => { handlers[name] = handler; },
      clients: { claim: async () => {} }, skipWaiting: async () => {} },
    caches: { open: async () => cache, keys: async () => ['worldview-v1', 'worldview-v2', 'unrelated'],
      delete: async key => { deleted.push(key); } },
    fetch: async (...args) => { requests.push(args); return fetcher(...args); },
  });
  const run = (path, mode = 'cors') => {
    let response;
    handlers.fetch({ request: { url: 'http://localhost:3001' + path, method: 'GET', mode },
      respondWith: value => { response = value; } });
    return response;
  };
  return { handlers, stored, deleted, requests, run };
}

test('RF and OSINT API calls bypass cache entirely', () => {
  const env = setup();
  for (const path of ['/api/rfsim/snapshot', '/api/flights', '/api']) assert.equal(env.run(path), undefined);
  assert.equal(env.requests.length, 0);
});
test('navigation refreshes from network despite an old cached shell', async () => {
  const env = setup(); env.stored.set('/index.html', new Response('old'));
  assert.equal(await (await env.run('/', 'navigate')).text(), 'fresh');
  assert.equal(env.requests[0][1].cache, 'no-store');
  assert.equal(await env.stored.get('/index.html').text(), 'fresh');
});
test('only offline navigation may fall back to the cached shell', async () => {
  const env = setup(async () => { throw new Error('offline'); });
  env.stored.set('/index.html', new Response('offline shell'));
  assert.equal(await (await env.run('/', 'navigate')).text(), 'offline shell');
  await assert.rejects(env.run('/assets/missing.js'), /offline/);
});
test('HTML returned for a missing JS asset is never cached as JavaScript', async () => {
  const env = setup(async () => new Response('<html>shell</html>', { headers: { 'content-type': 'text/html' } }));
  await env.run('/assets/old.js');
  assert.equal(env.stored.size, 0);
});
test('upgrade removes only obsolete WorldView caches', async () => {
  const env = setup(); let work;
  env.handlers.activate({ waitUntil: promise => { work = promise; } });
  await work;
  assert.deepEqual(env.deleted, ['worldview-v1']);
});
