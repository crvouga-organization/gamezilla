import type { Timers } from '@platform/clock-shared/types';
import type { HeldPush, PushConsent, PushPort } from './push';

const LONGEST_TAKE_MS = 30_000;

type WebSubscription = {
  readonly endpoint: string;
  readonly options: { readonly applicationServerKey: ArrayBuffer | null };
  toJSON(): { readonly keys?: Readonly<Record<string, string>> };
  unsubscribe(): Promise<boolean>;
};

type WebRegistration = {
  readonly pushManager: {
    getSubscription(): Promise<WebSubscription | null>;
    subscribe(options: {
      readonly userVisibleOnly: true;
      readonly applicationServerKey: string;
    }): Promise<WebSubscription>;
  };
};

type WorkerMessage = { readonly data: unknown };

export type WebPushParts = {
  readonly workers: {
    readonly ready: Promise<WebRegistration>;
    getRegistration(): Promise<WebRegistration | undefined>;
    addEventListener(
      type: 'message',
      listener: (message: WorkerMessage) => void
    ): void;
    removeEventListener(
      type: 'message',
      listener: (message: WorkerMessage) => void
    ): void;
  };
  readonly notifications: {
    readonly permission: PushConsent;
    requestPermission(): Promise<PushConsent>;
  } | null;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
};

function base64Url(bytes: ArrayBuffer): string {
  return btoa(
    String.fromCharCode(...new Uint8Array(bytes, 0, bytes.byteLength))
  )
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

function heldPush(subscription: WebSubscription | null): HeldPush | null {
  const serverKey = subscription?.options.applicationServerKey;
  const keys = subscription?.toJSON().keys;
  const messageKey = keys?.['p256dh'];
  const messageSecret = keys?.['auth'];
  if (!(subscription && serverKey && messageKey && messageSecret)) return null;
  return {
    endpoint: subscription.endpoint,
    messageKey,
    messageSecret,
    serverKey: base64Url(serverKey),
  };
}

function openedPath(data: unknown): string | null {
  if (typeof data !== 'object' || data === null) return null;
  if (!('kind' in data && 'path' in data)) return null;
  return data.kind === 'push-opened' && typeof data.path === 'string'
    ? data.path
    : null;
}

export function createWebPush(parts: WebPushParts): PushPort {
  const { workers, notifications, timers } = parts;
  const subscription = async () =>
    (await (await workers.getRegistration())?.pushManager.getSubscription()) ??
    null;
  const inTime = <T>(work: Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      const limit = timers.setTimeout(
        () => reject(new Error('The browser gave no push address in time')),
        LONGEST_TAKE_MS
      );
      void work.then(resolve, reject).finally(() => timers.clearTimeout(limit));
    });
  const take = async (serverKey: string): Promise<HeldPush> => {
    const { pushManager } = await workers.ready;
    const before = await pushManager.getSubscription();
    const kept = heldPush(before);
    if (kept?.serverKey === serverKey) return kept;
    await before?.unsubscribe();
    const taken = heldPush(
      await pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: serverKey,
      })
    );
    if (taken === null) throw new Error('The browser gave no push address');
    return taken;
  };
  return {
    needsInstall: notifications === null,
    consent: () => notifications?.permission ?? 'default',
    askConsent: () =>
      notifications?.requestPermission() ?? Promise.resolve('default'),
    held: async () => heldPush(await subscription()),
    take: (serverKey) => inTime(take(serverKey)),
    release: async () => {
      await (await subscription())?.unsubscribe();
    },
    onOpened: (listener) => {
      const heard = ({ data }: WorkerMessage): void => {
        const path = openedPath(data);
        if (path !== null) listener(path);
      };
      workers.addEventListener('message', heard);
      return () => workers.removeEventListener('message', heard);
    },
  };
}
