import { describe, expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { PushConsent } from '@platform/device-shared/push';
import { createWebPush } from '@platform/device-shared/web-push';

const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, at) => (at * 251) % 256);
const KEY = KEY_BYTES.toBase64({ alphabet: 'base64url', omitPadding: true });

type Subscription = {
  readonly endpoint: string;
  readonly options: { readonly applicationServerKey: ArrayBuffer };
  readonly toJSON: () => { readonly keys: Record<string, string> };
  readonly unsubscribe: () => Promise<boolean>;
};

function pretendPushManager() {
  let current: Subscription | null = null;
  let made = 0;
  return {
    getSubscription: async () => current,
    subscribe: async (asked: { readonly applicationServerKey: string }) => {
      const id = String(++made);
      const { buffer } = Uint8Array.fromBase64(asked.applicationServerKey, {
        alphabet: 'base64url',
      });
      current = {
        endpoint: `https://push.example/${id}`,
        options: { applicationServerKey: buffer },
        toJSON: () => ({ keys: { p256dh: `key-${id}`, auth: 'auth' } }),
        unsubscribe: async () => {
          current = null;
          return true;
        },
      };
      return current;
    },
  };
}

function pretendConsent() {
  let permission: PushConsent = 'default';
  return {
    get permission() {
      return permission;
    },
    requestPermission: async () => {
      permission = 'granted';
      return permission;
    },
  };
}

function openBrowser(
  options: { readonly worker?: boolean; readonly install?: boolean } = {}
) {
  const { clock, timers } = createHarnessClock();
  const heard = new Set<(message: { readonly data: unknown }) => void>();
  const registration = { pushManager: pretendPushManager() };
  const works = options.worker !== false;
  const push = createWebPush({
    workers: {
      ready: works ? Promise.resolve(registration) : new Promise(() => {}),
      getRegistration: async () => (works ? registration : undefined),
      addEventListener: (_type, listener) => void heard.add(listener),
      removeEventListener: (_type, listener) => void heard.delete(listener),
    },
    notifications: options.install ? null : pretendConsent(),
    timers,
  });
  return {
    clock,
    push,
    say: (data: unknown) => {
      for (const listener of heard) listener({ data });
    },
  };
}

describe('the push address of a browser', () => {
  test('is made for the key of this server', async () => {
    const { push } = openBrowser();
    expect(await push.held()).toBeNull();
    const taken = await push.take(KEY);
    expect(taken).toEqual({
      endpoint: 'https://push.example/1',
      messageKey: 'key-1',
      messageSecret: 'auth',
      serverKey: KEY,
    });
    expect(await push.held()).toEqual(taken);
    expect(await push.take(KEY)).toEqual(taken);
  });

  test('is another one for another key, and gone once released', async () => {
    const { push } = openBrowser();
    await push.take(KEY);
    const other = `B${KEY.slice(1)}`;
    expect(await push.take(other)).toMatchObject({
      endpoint: 'https://push.example/2',
      serverKey: other,
    });
    await push.release();
    expect(await push.held()).toBeNull();
    await push.release();
  });

  test('is not waited for longer than half a minute', async () => {
    const { push, clock } = openBrowser({ worker: false });
    expect(await push.held()).toBeNull();
    await push.release();
    const taking = push.take(KEY).then(
      () => 'taken',
      (error: Error) => error.message
    );
    clock.advance(30_000);
    expect(await taking).toBe('The browser gave no push address in time');
  });
});

describe('pushes in a browser', () => {
  test('ask the person', async () => {
    const { push } = openBrowser();
    expect(push.consent()).toBe('default');
    expect(await push.askConsent()).toBe('granted');
    expect(push.consent()).toBe('granted');
    expect(push.needsInstall).toBe(false);
  });

  test('need the app installed first where only an installed app may ask', async () => {
    const { push } = openBrowser({ install: true });
    expect(push.needsInstall).toBe(true);
    expect(push.consent()).toBe('default');
    expect(await push.askConsent()).toBe('default');
  });

  test('say which page a tapped one is about, until nobody listens', () => {
    const { push, say } = openBrowser();
    const opened: string[] = [];
    const stop = push.onOpened((path) => opened.push(path));
    say({ kind: 'push-opened', path: '/chess/multiplayer' });
    for (const other of [
      null,
      'push-opened',
      { kind: 'push-opened' },
      { kind: 'other', path: '/friends' },
    ])
      say(other);
    stop();
    say({ kind: 'push-opened', path: '/friends' });
    expect(opened).toEqual(['/chess/multiplayer']);
  });
});
