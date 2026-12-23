import { expect, test } from 'bun:test';
import { onDeviceReturn } from '@libs/app-root-client-ts/on-device-return';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { createWebAppLifecycle } from '@pkgs/device-shared-ts/web-app-lifecycle';
import { createHealthOriginAvailability } from '@pkgs/http-client-shared-ts/origin-availability';
import { createOriginAwareFetch } from '@pkgs/http-client-shared-ts/origin-aware-fetch';

const HEALTH = 'https://api.example.test/api/health';
const LOAD = 'https://api.example.test/api/query';

function browser() {
  const listeners = new Map<string, (() => void)[]>();
  const on = (type: string, listener: () => void): void => {
    listeners.set(type, [...(listeners.get(type) ?? []), listener]);
  };
  const document = {
    visibilityState: 'visible',
    addEventListener: on,
  };
  const window = { navigator: { onLine: true }, addEventListener: on };
  const fire = (type: string): void => {
    for (const listener of listeners.get(type) ?? []) listener();
  };
  return {
    document,
    window,
    show(state: 'visible' | 'hidden') {
      document.visibilityState = state;
      fire('visibilitychange');
    },
    connect(online: boolean) {
      window.navigator.onLine = online;
      fire(online ? 'online' : 'offline');
    },
  };
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 16; turn++) await Promise.resolve();
}

async function appThatLostItsConnection() {
  const { clock, timers } = createHarnessClock();
  const device = browser();
  const lifecycle = createWebAppLifecycle(device);
  const network = { up: true };
  const sent: string[] = [];
  const fetch = (input: RequestInfo | URL): Promise<Response> =>
    new Promise<Response>((resolve) => {
      if (!network.up) throw new TypeError('Failed to fetch');
      sent.push(
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url
      );
      resolve(Response.json({ status: 'ok' }));
    });
  const availability = createHealthOriginAvailability({
    healthUrl: HEALTH,
    fetch,
    clock,
    timers,
    onDeviceReturn: onDeviceReturn(lifecycle),
  });
  const server = createOriginAwareFetch({ fetch, availability });
  availability.start();
  await settle();

  network.up = false;
  await server(LOAD).catch(() => undefined);
  await settle();
  sent.length = 0;

  const loadsOnReturn: Promise<string>[] = [];
  lifecycle.subscribe((event) => {
    if (event !== 'foreground' && event !== 'online') return;
    loadsOnReturn.push(
      server(LOAD).then(
        () => 'arrived',
        () => 'refused'
      )
    );
  });
  return { availability, device, network, sent, server, loadsOnReturn };
}

// regression: returning-device-loads-refused-until-backoff
test('a load made as the person returns to the app is sent, not refused', async () => {
  const app = await appThatLostItsConnection();
  app.device.show('hidden');
  app.network.up = true;
  app.device.show('visible');

  expect(await Promise.all(app.loadsOnReturn)).toEqual(['arrived']);
  expect(app.sent).toContain(LOAD);
  app.availability.stop();
});

test('a load made as the connection comes back is sent at once', async () => {
  const app = await appThatLostItsConnection();
  app.device.connect(false);
  app.network.up = true;
  app.device.connect(true);

  expect(await Promise.all(app.loadsOnReturn)).toEqual(['arrived']);
  await settle();
  expect(app.availability.getSnapshot().phase).toBe('available');
  app.availability.stop();
});

test('loads are refused again when the app is still unreachable on return', async () => {
  const app = await appThatLostItsConnection();
  app.device.show('hidden');
  app.device.show('visible');
  await settle();

  app.network.up = true;
  expect(
    await app.server(LOAD).then(
      () => 'arrived',
      () => 'refused'
    )
  ).toBe('refused');
  expect(app.sent).not.toContain(LOAD);
  app.availability.stop();
});

test('a stopped app does not probe when the person returns', async () => {
  const app = await appThatLostItsConnection();
  app.availability.stop();
  app.network.up = true;
  app.device.show('hidden');
  app.device.show('visible');
  await settle();

  expect(app.sent).not.toContain(HEALTH);
});
