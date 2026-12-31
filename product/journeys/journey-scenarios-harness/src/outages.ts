import { present } from '@platform/assert-shared/present';
import {
  combineFaults,
  directFaults,
} from '@platform/deterministic-scenario-shared/system-definition';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import type { Run } from '@platform/test-runtime-shared/run-types';
import {
  cutRoomConnection,
  restoreRoomConnection,
} from '@product/spaces-harness/space-unreachable';
import {
  fallAsleep,
  leaveApp,
  partition,
  restoreActorConnection,
  restoreNetwork,
  returnToApp,
} from '@product/test-world-harness/actions';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import { HARNESS_ROOM_HOST_ID } from '@product/test-world-harness/server-nodes';
import type { Device } from './cast';
import { DEVICES, isDevice } from './cast';
import type { JourneyCommand } from './commands';
import { defineCommand, perform } from './commands';
import { reopenApp } from './device-commands';
import { decideOutcomes } from './errands';
import type { JourneyWorld, OutageKind } from './journey-world';
import { bePatient, isDisturbed, outagesOf, worldOf } from './journey-world';
import type { Survey } from './survey';

const RECOVERED_WITHIN_MS = 20_000;
const SENT_AGAIN_WITHIN_MS = 75_000;
const SERVER_LOST_FOR_MS = 15_000;
const OUTAGES_AT_ONCE = 2;
const API = '/api/';
const ANY_REQUEST = `${API}*`;
const CHANGES = '/api/mutations';
const LOST_ANSWER = { phase: 'before-ack' } as const;

type OutageSpec = FaultSpec & {
  readonly name: string;
  readonly kind: OutageKind;
  readonly visit?: typeof LOST_ANSWER;
  readonly begin: (
    s: ProductHarness,
    device: Device,
    fired: () => void
  ) => Promise<void>;
  readonly lift: (s: ProductHarness, device: Device) => Promise<void>;
};

const OUTAGES: readonly OutageSpec[] = [
  {
    name: 'loseConnection',
    kind: 'offline',
    fault: 'disconnect',
    boundary: 'device and network',
    level: 'ordinary',
    contract: 'A phone loses its signal at any moment and finds it again.',
    begin: async (s, device) => {
      await perform(partition, s, device);
    },
    lift: async (s, device) => {
      await perform(restoreActorConnection, s, device);
    },
  },
  {
    name: 'putAppAway',
    kind: 'put away',
    fault: 'lifecycle-race',
    boundary: 'person and app',
    level: 'ordinary',
    contract:
      'A person looks at another app or another tab for a while. The page behind it draws nothing and its timers run once a second, as browsers do it.',
    begin: async (s, device) => {
      worldOf(s).model.devices[device].app = 'away';
      await perform(leaveApp, s, device);
    },
    lift: async (s, device) => {
      await perform(returnToApp, s, device);
      worldOf(s).model.devices[device].app = 'open';
    },
  },
  {
    name: 'phoneFallsAsleep',
    kind: 'asleep',
    fault: 'lifecycle-race',
    boundary: 'phone and app',
    level: 'ordinary',
    contract:
      'A phone in a pocket stops the app and drops its connections. When it wakes up, everything the app was waiting for is overdue at once.',
    begin: async (s, device) => {
      worldOf(s).model.devices[device].app = 'away';
      await perform(fallAsleep, s, device);
    },
    lift: async (s, device) => {
      await perform(returnToApp, s, device);
      await perform(restoreActorConnection, s, device);
      worldOf(s).model.devices[device].app = 'open';
    },
  },
  {
    name: 'loseRoomConnection',
    kind: 'room lost',
    fault: 'disconnect',
    boundary: 'device and room',
    level: 'ordinary',
    contract:
      'A WebSocket dies while HTTP still works, and reconnecting takes a while.',
    begin: async (s, device) => {
      await perform(cutRoomConnection, s, device);
    },
    lift: async (s, device) => {
      await perform(restoreRoomConnection, s, device);
    },
  },
  {
    name: 'requestsFail',
    kind: 'requests fail',
    fault: 'failed-request',
    boundary: 'device and API',
    level: 'ordinary',
    contract: 'The API answers 503 for a while before a request takes effect.',
    begin: (s, device, fired) => {
      const { requests } = s.harness.loadBalancer;
      requests.set(device, 'POST', ANY_REQUEST, {
        outcome: 'fail',
        applied: fired,
      });
      return Promise.resolve();
    },
    lift: (s, device) => {
      const { requests } = s.harness.loadBalancer;
      requests.set(device, 'POST', ANY_REQUEST, null);
      return Promise.resolve();
    },
  },
  {
    name: 'requestsWait',
    kind: 'requests wait',
    fault: 'latency',
    boundary: 'device and API',
    level: 'ordinary',
    contract:
      'A change sent over a slow connection arrives late, perhaps after the app gave up on it and sent it again.',
    begin: (s, device, fired) => {
      s.harness.loadBalancer.requests.set(device, 'POST', CHANGES, {
        outcome: 'hold',
        applied: fired,
      });
      return Promise.resolve();
    },
    lift: (s, device) => {
      s.harness.loadBalancer.requests.set(device, 'POST', CHANGES, null);
      return Promise.resolve();
    },
  },
  {
    name: 'answersGetLost',
    kind: 'answers get lost',
    visit: LOST_ANSWER,
    fault: 'delayed-acknowledgement',
    boundary: 'device and API',
    level: 'ordinary',
    contract:
      'A change takes effect on the server and its answer never arrives, so the app sends it again.',
    begin: (s, device, fired) => {
      s.harness.net
        .holdHttp(device, CHANGES, { admitted: true })
        .acceptWithoutAnswer(fired);
      return Promise.resolve();
    },
    lift: (s, device) => {
      s.harness.net.releaseHttp(device, CHANGES);
      return Promise.resolve();
    },
  },
];

type SlowPhoneSpec = FaultSpec & {
  readonly name: string;
  readonly answersAfterMs: number;
};

const PAGE_AND_ITS_DATABASE = 'page and the worker that owns its database';

const SLOW_PHONES: readonly SlowPhoneSpec[] = [
  {
    name: 'phoneGetsSlow',
    answersAfterMs: 10,
    fault: 'latency',
    boundary: PAGE_AND_ITS_DATABASE,
    level: 'ordinary',
    contract:
      'Every statement is a message to the worker that owns the database of the browser, so the page is drawn before the answer arrives.',
  },
  {
    name: 'phoneGetsVerySlow',
    answersAfterMs: 30,
    fault: 'latency',
    boundary: PAGE_AND_ITS_DATABASE,
    level: 'harsh',
    contract:
      'A phone that is busy or short of memory answers every statement late, and opening the app takes well over a hundred of them, one after the other.',
  },
];

const HOLDS_UP_REQUESTS: ReadonlySet<OutageKind> = new Set<OutageKind>([
  'requests fail',
  'requests wait',
  'answers get lost',
]);

function outageOptions(world: JourneyWorld): [Device][] {
  if (world.outages.size >= OUTAGES_AT_ONCE) return [];
  return DEVICES.filter(
    (device) =>
      world.model.devices[device].app === 'open' && !isDisturbed(world, device)
  ).map((device): [Device] => [device]);
}

function outageCommand({
  name,
  kind,
  visit,
  begin,
  lift,
}: OutageSpec): JourneyCommand {
  return defineCommand<[Device]>({
    name,
    leadsTo: [AWAY.has(kind) ? 'personReturns' : 'connectionRecovers'],
    options: outageOptions,
    act: async (s, world, device) => {
      world.outages.set(`${kind} on ${device}`, {
        device,
        kind,
        lift: () => lift(s, device),
      });
      if (HOLDS_UP_REQUESTS.has(kind)) bePatient(world, SENT_AGAIN_WITHIN_MS);
      await begin(s, device, () =>
        world.faults.visit(name, [device], true, visit)
      );
    },
  });
}

function slowPhoneCommand({
  name,
  answersAfterMs,
}: SlowPhoneSpec): JourneyCommand {
  return defineCommand<[Device]>({
    name,
    options: ({ slowPhones }) =>
      DEVICES.filter((device) => !slowPhones.has(device)).map(
        (device): [Device] => [device]
      ),
    act: (s, { slowPhones }, device) => {
      slowPhones.add(device);
      s.harness.setDeviceDataDelay(device, answersAfterMs);
      return Promise.resolve();
    },
  });
}

export const filesGetLost = defineCommand<[]>({
  name: 'filesGetLost',
  leadsTo: ['connectionRecovers'],
  options: ({ files, outages }) =>
    files.delivery === null || outages.has('files get lost') ? [] : [[]],
  act: (_, { files, outages }) => {
    const delivery = present(
      files.delivery,
      'the files of the app on their way'
    );
    delivery.loseFiles();
    outages.set('files get lost', {
      device: 'everyone',
      kind: 'files get lost',
      lift: () => {
        delivery.bringFiles();
        return Promise.resolve();
      },
    });
    return Promise.resolve();
  },
});

async function liftOutages(
  world: JourneyWorld,
  device: Device,
  isMeant: (kind: OutageKind) => boolean = () => true
): Promise<void> {
  const felt = new Set(outagesOf(world, device));
  for (const [name, outage] of [...world.outages]) {
    if (!felt.has(outage) || !isMeant(outage.kind)) continue;
    await outage.lift();
    world.outages.delete(name);
  }
}

const AWAY: ReadonlySet<OutageKind> = new Set<OutageKind>([
  'put away',
  'asleep',
]);

const personReturns = defineCommand<[Device]>({
  name: 'personReturns',
  weight: 4,
  whileAway: true,
  options: (world) =>
    DEVICES.filter((device) => world.model.devices[device].app === 'away').map(
      (device): [Device] => [device]
    ),
  act: (_, world, device) =>
    liftOutages(world, device, (kind) => AWAY.has(kind)),
});

const connectionRecovers = defineCommand<[Device]>({
  name: 'connectionRecovers',
  weight: 4,
  options: (world) =>
    DEVICES.filter((device) => outagesOf(world, device).length > 0).map(
      (device): [Device] => [device]
    ),
  act: async (s, world, device) => {
    await liftOutages(world, device);
    await s.session.advanceTime(RECOVERED_WITHIN_MS);
  },
});

const loseServer = defineCommand<[]>({
  name: 'loseServer',
  options: ({ servers }) => (servers.running > 1 ? [[]] : []),
  act: async (s, { servers }) => {
    const [lost] = s.harness.serverIds();
    await s.harness.dropServer(present(lost, 'a running server'));
    servers.running -= 1;
    await s.session.advanceTime(SERVER_LOST_FOR_MS);
  },
});

export const OUTAGE_COMMANDS = [
  ...OUTAGES.map(outageCommand),
  ...SLOW_PHONES.map(slowPhoneCommand),
  connectionRecovers,
  personReturns,
  loseServer,
];

export const APP_FAULTS: Readonly<Record<string, FaultSpec>> = {
  ...Object.fromEntries(
    [...OUTAGES, ...SLOW_PHONES].map(
      ({ name, fault, boundary, level, contract }) => [
        name,
        { fault, boundary, level, contract },
      ]
    )
  ),
  filesGetLost: {
    fault: 'failed-request',
    boundary: 'device and the files of the app',
    level: 'ordinary',
    contract:
      'While a phone changes networks, files of the app that a screen needs are lost on their way. The app asks for them again until they arrive.',
  },
  loseServer: {
    fault: 'process-restart',
    boundary: 'API server',
    level: 'ordinary',
    contract:
      'One of two servers goes away for a release. It finishes what it was answering, and the next request reaches the other, which remembers none of it.',
  },
};

function connectionFaults(s: ProductHarness) {
  const choices = outageOptions(worldOf(s));
  const simulated = productExtra(s).ui.kind !== 'bun-webview';
  const servers = s.harness.serverIds();
  const offline = (device: Device) =>
    s.actors.get(device)?.network.isOffline() ??
    servers.every((server) => s.harness.net.isPartitioned(server, device));
  const cut = (device: Device) =>
    s.harness.net.isPartitioned(HARNESS_ROOM_HOST_ID, device);
  const away = {
    choices: simulated ? choices : [],
    evidence: DEVICES.filter(
      (device) => worldOf(s).model.devices[device].app === 'away'
    ).join(','),
  };
  return {
    putAppAway: away,
    phoneFallsAsleep: away,
    loseConnection: {
      choices: choices.filter(([device]) => !offline(device)),
      evidence: DEVICES.filter(offline).join(','),
    },
    loseRoomConnection: {
      choices: simulated ? choices.filter(([device]) => !cut(device)) : [],
      evidence: DEVICES.filter(cut).join(','),
    },
    loseServer: {
      choices: simulated && servers.length > 1,
      evidence: servers.length,
    },
  };
}

function watchRequests(s: ProductHarness, world: JourneyWorld) {
  const available = new Set(outageOptions(world).map(([device]) => device));
  return s.harness.loadBalancer.onRoute(({ from, to, method, path }) => {
    if (
      to === null ||
      method !== 'POST' ||
      !isDevice(from) ||
      !available.has(from)
    )
      return;
    if (path.startsWith(API)) world.faults.visit('requestsFail', [from], false);
    if (path === CHANGES) {
      world.faults.visit('requestsWait', [from], false);
      world.faults.visit('answersGetLost', [from], false, LOST_ANSWER);
    }
  });
}

function watchPhones(s: ProductHarness, world: JourneyWorld) {
  const alreadySlow = new Set(world.slowPhones);
  return s.harness.onDeviceData((id, delayMs) => {
    if (!isDevice(id)) return;
    for (const { name, answersAfterMs } of SLOW_PHONES) {
      if (delayMs === answersAfterMs && world.slowPhones.has(id))
        world.faults.visit(name, [id], true);
      else if (delayMs === 0 && !alreadySlow.has(id))
        world.faults.visit(name, [id], false);
    }
  });
}

export function watchOutages(names: readonly string[]) {
  const deferred = names.filter(
    (name) =>
      name === filesGetLost.name ||
      SLOW_PHONES.some((phone) => phone.name === name) ||
      OUTAGES.some(
        (outage) => outage.name === name && HOLDS_UP_REQUESTS.has(outage.kind)
      )
  );
  return combineFaults<ProductHarness>(
    directFaults((s) =>
      Object.fromEntries(
        Object.entries(connectionFaults(s)).filter(([name]) =>
          names.includes(name)
        )
      )
    ),
    (s) => {
      const world = worldOf(s);
      const finish = world.faults.watch(...deferred);
      if (productExtra(s).ui.kind === 'bun-webview') return finish;
      const stopRequests = watchRequests(s, world);
      const stopPhones = watchPhones(s, world);
      return () => {
        stopRequests();
        stopPhones();
        return finish();
      };
    }
  );
}

export type Look = (s: ProductHarness) => Promise<Survey>;

export async function recoverAndLook(
  {
    run,
    surface,
  }: {
    readonly run: Run<ProductHarness>;
    readonly surface: ProductHarness;
  },
  look: Look
): Promise<void> {
  const world = worldOf(surface);
  for (const device of DEVICES) await liftOutages(world, device);
  for (const device of world.slowPhones)
    surface.harness.setDeviceDataDelay(device, 0);
  if (await restoreNetwork.enabled(surface)) await run.apply(restoreNetwork);
  for (const device of DEVICES)
    if (world.model.devices[device].app === 'closed')
      await reopenApp(surface, world, device);
  await run.advanceTime(world.seen.patienceMs);
  decideOutcomes(world);
  world.seen.survey = await look(surface);
}
