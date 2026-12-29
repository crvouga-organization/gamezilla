import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { createHealthOriginAvailability } from '@platform/http-client-shared/origin-availability';
import type { HttpFetch } from '@platform/http-client-shared/types';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import {
  createServerDemand,
  type ServerDemand,
} from '@platform/sync-engine-snapshots-client/server-demand';
import {
  createDemandedOrigin,
  createDemandingHttp,
  createDemandingLinks,
  createFirstContact,
} from '@product/app-root-client/server-demand-ports';
import {
  finishGuestIntroduction,
  keepGuestUnmet,
  startGuestIntroduction,
} from '@product/auth-shared/guest-introduction';
import { clientEnvDouble } from './client-env-double';

const SERVER = 'https://api.test';
const GUEST = '00000001-0000-4000-8000-000000000000';

function watchedDemand(): ServerDemand & { readonly reasons: string[] } {
  const demand = createServerDemand();
  const reasons: string[] = [];
  demand.onNeeded((reason) => reasons.push(reason));
  return { ...demand, reasons };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 100; i++) await Promise.resolve();
}

function serverWithHealth(isUp = true) {
  const time = createHarnessClock();
  const state = { isUp, probes: 0 };
  const fetch: HttpFetch = async () => {
    state.probes += 1;
    return Response.json({ status: 'ok' }, { status: state.isUp ? 200 : 503 });
  };
  const physical = createHealthOriginAvailability({
    healthUrl: `${SERVER}/api/health`,
    fetch,
    timers: time.timers,
    clock: time.clock,
  });
  const demand = watchedDemand();
  const origin = createDemandedOrigin(demand, physical);
  return { time, state, demand, origin };
}

test('a request about one person opens contact, a request for everyone does not', async () => {
  const demand = watchedDemand();
  const sent: string[] = [];
  const send = createDemandingHttp(demand, async (input) => {
    sent.push(String(input));
    return new Response('ok');
  });

  await send(`${SERVER}/api/answers?ask=settings`);
  await send(`${SERVER}/answers/index.json`);
  expect(demand.isNeeded()).toBe(false);

  await send(`${SERVER}/api/query`);
  expect(demand.reasons).toEqual(['request:/api/query']);
  expect(sent).toHaveLength(3);
});

test('the server is not looked for before something needs it', async () => {
  const { origin, demand, state } = serverWithHealth();
  const heard: string[] = [];
  origin.subscribe(() => heard.push(origin.getSnapshot().phase));

  origin.start();
  await settle();
  expect(state.probes).toBe(0);
  expect(origin.getSnapshot()).toMatchObject({
    phase: 'probing',
    notAskedYet: true,
  });

  demand.need('play-together');
  await settle();
  expect(state.probes).toBe(1);
  expect(origin.getSnapshot().phase).toBe('available');
  expect(origin.getSnapshot().notAskedYet).not.toBe(true);
  expect(heard.at(-1)).toBe('available');
});

test('a stopped look for the server stays stopped when the need comes', async () => {
  const { origin, demand, state } = serverWithHealth();
  origin.start();
  origin.stop();

  demand.need('play-together');
  await settle();

  expect(state.probes).toBe(0);
});

test('waiting for the server is a need of its own', async () => {
  const { origin, demand } = serverWithHealth();
  origin.start();

  await origin.waitUntilAvailable();

  expect(demand.reasons).toEqual(['wait-for-server']);
});

test('sending someone a space link opens contact, copying anything else does not', async () => {
  const demand = watchedDemand();
  const copied: string[] = [];
  const shared: string[] = [];
  const env = clientEnvDouble();
  const links = createDemandingLinks(demand, {
    clipboard: {
      ...env.clipboard,
      writeText: async (text) => {
        copied.push(text);
      },
    },
    shareLink: async (path) => {
      shared.push(path);
    },
  });

  await links.clipboard.writeText('1. e4 e5');
  await links.clipboard.writeText('https://game.test/spaces');
  await links.shareLink?.('/profile/alice', { title: 'Alice' });
  expect(demand.isNeeded()).toBe(false);

  await links.clipboard.writeText(
    'Join me: https://game.test/space/abc?from=x'
  );
  expect(demand.reasons).toEqual(['shared-link']);
  expect(copied).toHaveLength(3);
  expect(shared).toEqual(['/profile/alice']);
});

test('sharing a space link through the device opens contact too', async () => {
  const demand = watchedDemand();
  const links = createDemandingLinks(demand, {
    clipboard: clientEnvDouble().clipboard,
    shareLink: async () => undefined,
  });

  await links.shareLink?.('/space/abc', { title: 'A space' });

  expect(demand.reasons).toEqual(['shared-link']);
});

async function guestAtTheDoor(options: { readonly serverIsUp: boolean }) {
  const world = serverWithHealth(options.serverIsUp);
  const secureStorage = createSecureStorageStore(createInMemorySecureStorage());
  await keepGuestUnmet(secureStorage, GUEST);
  world.demand.onNeeded(() => {
    void startGuestIntroduction(secureStorage, GUEST);
  });
  world.origin.start();
  const contact = createFirstContact(world.demand, world.origin, {
    secureStorage,
    timers: world.time.timers,
  });
  const asked: { answer: boolean | 'waiting' } = { answer: 'waiting' };
  const ask = async (): Promise<void> => {
    asked.answer = 'waiting';
    asked.answer = await contact();
  };
  return { ...world, secureStorage, ask, asked };
}

test('a choice about the account waits until the server knows the guest', async () => {
  const guest = await guestAtTheDoor({ serverIsUp: true });

  void guest.ask();
  await settle();
  expect(guest.demand.reasons).toEqual(['account-choice']);
  expect(guest.asked.answer).toBe('waiting');

  await finishGuestIntroduction(guest.secureStorage);
  await settle();
  expect(guest.asked.answer).toBe(true);
});

test('a guest the server never confirms can still choose after a while', async () => {
  const guest = await guestAtTheDoor({ serverIsUp: true });

  void guest.ask();
  await settle();
  guest.time.clock.advance(15_000);
  await settle();

  expect(guest.asked.answer).toBe(true);
});

test('a choice about the account is refused at once while the server is away', async () => {
  const guest = await guestAtTheDoor({ serverIsUp: false });

  void guest.ask();
  await settle();
  guest.time.clock.advance(15_000);
  await settle();

  expect(guest.asked.answer).toBe(false);
});

test('a known guest chooses without waiting', async () => {
  const guest = await guestAtTheDoor({ serverIsUp: true });
  await finishGuestIntroduction(guest.secureStorage);
  guest.demand.need('friends');
  await settle();

  void guest.ask();
  await Promise.resolve();
  await Promise.resolve();

  expect(guest.asked.answer).toBe(true);
  expect(guest.demand.reasons).toEqual(['friends']);
});
