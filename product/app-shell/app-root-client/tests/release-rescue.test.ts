import { expect, test } from 'bun:test';
import {
  createRescue,
  type RescuePorts,
} from '@product/app-root-client/release-rescue';

const BROKEN = 'a'.repeat(32);
const FIXED = 'b'.repeat(32);

function crashedPage(running: string | null = `${BROKEN}.5`) {
  const site = { release: BROKEN, page: BROKEN };
  const done: string[] = [];
  let tried: string | undefined;
  const worker: {
    installing: object | null;
    waiting: object | null;
    update: () => Promise<void>;
  } = {
    installing: null,
    waiting: null,
    update: async () => void done.push('update'),
  };
  const ports: RescuePorts = {
    running,
    read: async (path) =>
      path === '/'
        ? `<meta name="client-build" content="${site.page}.6" />`
        : JSON.stringify({ client: site.release, sequence: 6 }),
    worker: async () => worker,
    startWaiting: async () => void done.push('start'),
    lastTried: {
      get: () => tried,
      set: (release) => {
        tried = release;
      },
    },
    reload: () => void done.push('reload'),
  };
  return { site, done, worker, ports, rescue: createRescue(ports) };
}

test('a page that failed to start restarts once on the next release', async () => {
  const { site, done, worker, rescue } = crashedPage();
  expect(await rescue()).toBe(false);
  site.release = FIXED;
  expect(await rescue()).toBe(false);
  expect(done).toEqual([]);

  site.page = FIXED;
  worker.installing = {};
  expect(await rescue()).toBe(false);
  worker.installing = null;
  worker.waiting = {};
  expect(await rescue()).toBe(true);
  expect(done).toEqual(['start', 'reload']);

  expect(await rescue()).toBe(false);
  expect(done).toHaveLength(2);
});

test('a page without a saved copy restarts, and a page that names no build stays', async () => {
  const plain = crashedPage();
  Object.assign(plain.site, { release: FIXED, page: FIXED });
  const rescue = createRescue({
    ...plain.ports,
    worker: async () => undefined,
  });
  expect(await rescue()).toBe(true);
  expect(plain.done).toEqual(['reload']);

  const unnamed = crashedPage(null);
  Object.assign(unnamed.site, { release: FIXED, page: FIXED });
  expect(await unnamed.rescue()).toBe(false);
});
