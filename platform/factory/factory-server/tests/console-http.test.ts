import { expect, test } from 'bun:test';
import {
  emptyState,
  memoryProvider,
} from '@platform/factory-adapter-memory-shared/memory-provider';
import { createConsole } from '@platform/factory-shared/console';
import { createHandler } from '../src/console-http';

function desk() {
  const memory = memoryProvider(emptyState());
  const ports = {
    pause: memory.pause(),
    ...memory.host(),
    ...memory.tracker(),
    pipelines: memory.pipelines(),
    settings: memory.settings(),
    clock: { now: () => 0 },
    schedule: { pipeline: 'factory' },
  };
  const identity = { name: 'owner/repo', providers: {}, links: {} };
  return { console: createConsole(ports, identity, 0) };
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
