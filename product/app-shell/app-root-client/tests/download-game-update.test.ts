import { afterEach, expect, test } from 'bun:test';
import { downloadGameUpdate } from '@product/app-root-client/wall-offline-play';

const OLD = 'a'.repeat(32);
const NEW = 'b'.repeat(32);

const workers = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
const caches = Object.getOwnPropertyDescriptor(globalThis, 'caches');

function restore(
  target: object,
  key: string,
  before: PropertyDescriptor | undefined
) {
  if (before === undefined) Reflect.deleteProperty(target, key);
  else Object.defineProperty(target, key, before);
}

afterEach(() => {
  restore(navigator, 'serviceWorker', workers);
  restore(globalThis, 'caches', caches);
});

function page(client: string) {
  return new Response(
    `<head><meta name="client-build" content="${client}.7"></head>`
  );
}

function browser(served: string) {
  const ledger = new Map([['/running', 'offline-play-' + OLD]]);
  const pages = new Map([['offline-play-' + OLD, OLD]]);
  const state = { served, updates: 0 };
  const registration: {
    active: { scriptURL: string };
    installing: null;
    waiting: EventTarget | null;
    update: () => Promise<void>;
  } = {
    active: { scriptURL: 'https://app.example/offline-play.js' },
    installing: null,
    waiting: null,
    update: async () => {
      state.updates += 1;
      if (pages.has('offline-play-' + state.served)) return;
      ledger.set('/waiting', 'offline-play-' + state.served);
      pages.set('offline-play-' + state.served, state.served);
      registration.waiting = Object.assign(new EventTarget(), {
        state: 'installed',
      });
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => registration },
  });
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      open: async () => ({
        match: async (role: string) => {
          const name = ledger.get(role);
          return name === undefined ? undefined : new Response(name);
        },
      }),
      match: async (_path: string, options: { cacheName: string }) => {
        const client = pages.get(options.cacheName);
        return client === undefined ? undefined : page(client);
      },
    },
  });
  return state;
}

const download = () => downloadGameUpdate(NEW, new AbortController().signal);

// regression: old-files-after-a-release-held-updates-back
test('a server that still hands out the old worker has not delivered the release', async () => {
  const state = browser(OLD);
  expect(await download()).toBe(false);
  state.served = NEW;
  expect(await download()).toBe(true);
});

test('a release already held is not downloaded again, even by an old server', async () => {
  const state = browser(NEW);
  expect(await download()).toBe(true);
  state.served = OLD;
  expect(await download()).toBe(true);
  expect(state.updates).toBe(1);
});
