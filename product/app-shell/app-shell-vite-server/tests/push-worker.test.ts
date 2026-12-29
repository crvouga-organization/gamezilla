import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

const PUSH = {
  id: 'games:turn:game-1:bob',
  title: "It's your turn",
  body: '2 hours left to move.',
  path: '/chess/multiplayer',
  always: false,
};

type AppWindow = { readonly focused: boolean };

function appWindows(windows: readonly AppWindow[], happened: unknown[]) {
  const clients = windows.map((window, index) => ({
    ...window,
    focus: async () => {
      happened.push(['focus', index]);
    },
    postMessage: (message: unknown) => {
      happened.push(['told', index, message]);
    },
  }));
  return {
    matchAll: async (options: unknown) => {
      expect(options).toEqual({ type: 'window', includeUncontrolled: true });
      return clients;
    },
    openWindow: async (path: string) => {
      happened.push(['opened', path]);
    },
  };
}

async function openWorker(windows: readonly AppWindow[]) {
  const listeners = new Map<string, (event: unknown) => void>();
  const happened: unknown[] = [];
  runInNewContext(
    await Bun.file(join(import.meta.dir, '../src/offline-worker.js')).text(),
    {
      self: {
        location: { origin: 'https://example.test' },
        addEventListener: (type: string, fn: (event: unknown) => void) => {
          listeners.set(type, fn);
        },
        registration: {
          showNotification: async (title: string, options: unknown) => {
            happened.push(['shown', title, options]);
          },
        },
        clients: appWindows(windows, happened),
      },
      release: { version: 'v1', entry: '/assets/index-1.js', paths: [] },
    }
  );
  const dispatch = async (type: string, event: object) => {
    const waiting: Promise<unknown>[] = [];
    listeners.get(type)?.({
      ...event,
      waitUntil: (work: Promise<unknown>) => waiting.push(work),
    });
    await Promise.all(waiting);
    return structuredClone(happened);
  };
  return {
    push: (push: object = {}) =>
      dispatch('push', { data: { json: () => ({ ...PUSH, ...push }) } }),
    tap: () =>
      dispatch('notificationclick', {
        notification: {
          data: { path: PUSH.path },
          close: () => happened.push(['closed']),
        },
      }),
  };
}

const SHOWN = [
  'shown',
  PUSH.title,
  {
    body: PUSH.body,
    tag: PUSH.id,
    renotify: true,
    icon: '/pwa/manifest-icon-192.maskable.png',
    data: { path: PUSH.path },
  },
];

test('a push is shown while the app is closed or behind something else', async () => {
  expect(await (await openWorker([])).push()).toEqual([SHOWN]);
  expect(await (await openWorker([{ focused: false }])).push()).toEqual([
    SHOWN,
  ]);
});

test('a push stays silent while the person is looking at the app', async () => {
  const worker = await openWorker([{ focused: false }, { focused: true }]);
  expect(await worker.push()).toEqual([]);
});

test('a device that takes silence badly is always shown the push', async () => {
  const worker = await openWorker([{ focused: true }]);
  expect(await worker.push({ always: true })).toEqual([SHOWN]);
});

test('tapping it opens the page', async () => {
  expect(await (await openWorker([])).tap()).toEqual([
    ['closed'],
    ['opened', PUSH.path],
  ]);
});

test('tapping it while the app is open goes to the page there', async () => {
  const worker = await openWorker([{ focused: false }, { focused: false }]);
  expect(await worker.tap()).toEqual([
    ['closed'],
    ['told', 0, { kind: 'push-opened', path: PUSH.path }],
    ['focus', 0],
  ]);
});
