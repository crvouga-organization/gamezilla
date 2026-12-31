import { expect, test } from 'bun:test';
import { emptyState, memoryProvider } from '../adapters/memory/provider';
import { createConsole } from '../app/console';
import { createHandler } from '../app/console-http';
import { workerHandler } from '../entry/console-worker';
import { request } from './merge-queue-fixture';

const IDENTITY = {
  name: 'owner/repo',
  providers: { tracker: 'memory' },
  links: {},
};

function desk(cacheMs = 0) {
  const state = emptyState();
  state.items = [
    { id: '5', title: 'Ready', body: null, ready: true, closes: true },
    { id: '6', title: 'Stuck', body: null, ready: false, closes: true },
  ];
  state.triaged = [{ id: '6', reason: 'hard' }];
  state.requests = [
    {
      ...request(9, { autoMerge: true }),
      item: '5',
      reference: 'r',
      createdAt: 'then',
      open: true,
      merged: false,
    },
  ];
  const memory = memoryProvider(state);
  const time = { now: 1000 };
  const ports = {
    pause: memory.pause(),
    ...memory.host(),
    ...memory.tracker(),
    pipelines: memory.pipelines(),
    settings: memory.settings(),
    clock: { now: () => time.now },
  };
  return {
    state,
    time,
    ports,
    console: createConsole(ports, IDENTITY, cacheMs),
  };
}
const call = (
  handle: (request: Request) => Promise<Response>,
  path: string,
  body?: object,
  headers: Record<string, string> = {}
) =>
  handle(
    new Request(`https://console.test${path}`, {
      method: body ? 'POST' : 'GET',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
  );

test('the overview speaks in factory terms, whatever provider answers', async () => {
  const overview = await desk().console.overview();
  expect(overview).toMatchObject({
    name: 'owner/repo',
    providers: { tracker: 'memory' },
    stale: false,
    status: { paused: false, autoMerge: [{ id: '9' }] },
    queue: [{ id: '5', title: 'Ready' }],
    triage: [{ id: '6' }],
    requests: [{ id: '9', autoMerge: true, author: 'person' }],
    settings: [{ name: 'FACTORY_ENABLED', value: 'true' }],
  });
  expect(JSON.stringify(overview)).not.toMatch(/pull|issue|github/i);
});

test('a failing provider keeps the last good section and says the data is stale', async () => {
  const { console: panel, ports, time } = desk(10);
  const queued = ports.backlog.queued;
  let broken = false;
  Object.assign(ports.backlog, {
    queued: (limit: number) =>
      broken ? Promise.reject(new Error('tracker down')) : queued(limit),
  });
  expect((await panel.overview()).queue).toHaveLength(1);
  broken = true;
  time.now += 5;
  expect((await panel.overview()).stale).toBeFalse();
  time.now += 10;
  const stale = await panel.overview();
  expect(stale.stale).toBeTrue();
  expect(stale.errors).toEqual({ queue: 'tracker down' });
  expect(stale.queue).toHaveLength(1);
});

test('operator actions change the factory through its ports', async () => {
  const { console: panel, state } = desk();
  const act = async (name: string, input: object = {}) =>
    (await panel.act(name, input)).body;
  expect(await act('pause', { reason: ' restructure ' })).toMatchObject({
    ok: true,
    result: { alreadyPaused: false, disabled: ['9'] },
  });
  expect(state.pauses[0]?.reason).toBe('restructure');
  expect((await panel.overview()).status?.paused).toBeTrue();
  expect(await act('resume')).toMatchObject({ result: { wasPaused: true } });
  expect(await act('enable-auto-merge', { number: 9 })).toMatchObject({
    ok: true,
  });
  expect(state.requests[0]?.autoMerge).toBeTrue();
  expect(await act('disable-auto-merge', { id: '9' })).toMatchObject({
    ok: true,
  });
  expect(await act('queue-add', { id: '6' })).toMatchObject({ ok: true });
  expect(await act('queue-remove', { id: '5' })).toMatchObject({ ok: true });
  expect(state.items.map((item) => item.ready)).toEqual([false, true]);
  expect(await act('dispatch')).toMatchObject({ message: 'Run started.' });
  expect(state.started).toEqual([{ pipeline: 'factory', inputs: {} }]);
  expect(await act('enable', { enabled: false })).toMatchObject({
    enabled: false,
  });
  expect((await panel.overview()).settings).toEqual([
    { name: 'FACTORY_ENABLED', value: 'false' },
  ]);
});

test('bad input is refused before any port is called, and failures are reported', async () => {
  const { console: panel, state } = desk();
  for (const [name, input] of [
    ['pause', {}],
    ['pause', { reason: 'x'.repeat(201) }],
    ['enable', { enabled: 'yes' }],
    ['enable-auto-merge', { id: '../9' }],
    ['enable-auto-merge', { number: 0 }],
    ['queue-add', {}],
  ] as const)
    expect((await panel.act(name, input)).status).toBe(400);
  expect((await panel.act('launch', {})).status).toBe(404);
  expect(await panel.act('enable-auto-merge', { id: '404' })).toMatchObject({
    status: 502,
    body: { ok: false, error: '#404 was not found' },
  });
  expect(state.pauses).toEqual([]);
});

test('the HTTP adapter gates the API with the console token and serves assets otherwise', async () => {
  const handle = createHandler({
    console: desk().console,
    token: 'secret',
    assets: async () => new Response('page'),
  });
  expect((await call(handle, '/api/health')).status).toBe(200);
  expect((await call(handle, '/api/overview')).status).toBe(401);
  const wrong = { Authorization: 'Bearer secres' };
  expect((await call(handle, '/api/overview', undefined, wrong)).status).toBe(
    401
  );
  const auth = { Authorization: 'Bearer secret' };
  const overview = await call(handle, '/api/overview', undefined, auth);
  expect(await overview.json()).toMatchObject({ name: 'owner/repo' });
  expect((await call(handle, '/api/pause', {}, auth)).status).toBe(400);
  expect((await call(handle, '/api/nothing', undefined, auth)).status).toBe(
    404
  );
  expect(await (await call(handle, '/')).text()).toBe('page');
  const bare = createHandler({ console: desk().console });
  expect((await call(bare, '/')).status).toBe(404);
});

test('the Cloudflare entry needs its secret and never calls out without it', async () => {
  const env = {
    FACTORY_REPO: 'owner/repo',
    ASSETS: { fetch: async () => new Response('page') },
  };
  const offline = async (): Promise<Response> => {
    throw new Error('unexpected request');
  };
  const missing = workerHandler(env, offline, () => 0);
  const reply = await call(missing, '/api/overview');
  expect(reply.status).toBe(503);
  expect(await call(missing, '/').then((page) => page.text())).toBe('page');
  const urls: string[] = [];
  const live = workerHandler(
    { ...env, GITHUB_TOKEN: 'token' },
    async (url) => {
      urls.push(url);
      return new Response('[]');
    },
    () => 0
  );
  const overview = await (await call(live, '/api/overview')).json();
  expect(overview).toMatchObject({
    name: 'owner/repo',
    links: { home: 'https://github.com/owner/repo' },
  });
  expect(
    urls.every((url) => url.startsWith('https://api.github.com/'))
  ).toBeTrue();
});
