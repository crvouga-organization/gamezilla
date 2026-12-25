import { present } from '@platform/assert-shared/present';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import type { Run } from '@platform/test-runtime-shared/run-types';
import {
  cutRoomConnection,
  restoreRoomConnection,
} from '@product/spaces-harness/space-unreachable';
import {
  partition,
  restoreActorConnection,
  restoreNetwork,
} from '@product/test-world-harness/actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Device } from './cast';
import { DEVICES } from './cast';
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
const ANY_REQUEST = '/api/*';
const CHANGES = '/api/mutations';

type OutageSpec = FaultSpec & {
  readonly name: string;
  readonly kind: OutageKind;
  readonly begin: (s: ProductHarness, device: Device) => Promise<void>;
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
    begin: (s, device) => {
      const { requests } = s.harness.loadBalancer;
      requests.set(device, 'POST', ANY_REQUEST, 'fail');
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
    begin: (s, device) => {
      s.harness.loadBalancer.requests.set(device, 'POST', CHANGES, 'hold');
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
    fault: 'delayed-acknowledgement',
    boundary: 'device and API',
    level: 'ordinary',
    contract:
      'A change takes effect on the server and its answer never arrives, so the app sends it again.',
    begin: (s, device) => {
      s.harness.net
        .holdHttp(device, CHANGES, { admitted: true })
        .acceptWithoutAnswer();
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

function outageCommand({
  name,
  kind,
  begin,
  lift,
}: OutageSpec): JourneyCommand {
  return defineCommand<[Device]>({
    name,
    leadsTo: ['connectionRecovers'],
    options: (world) =>
      world.outages.size >= OUTAGES_AT_ONCE
        ? []
        : DEVICES.filter(
            (device) =>
              world.model.devices[device].app === 'open' &&
              !isDisturbed(world, device)
          ).map((device): [Device] => [device]),
    act: async (s, world, device) => {
      world.outages.set(`${kind} on ${device}`, {
        device,
        kind,
        lift: () => lift(s, device),
      });
      if (HOLDS_UP_REQUESTS.has(kind)) bePatient(world, SENT_AGAIN_WITHIN_MS);
      await begin(s, device);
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

async function liftOutages(world: JourneyWorld, device: Device): Promise<void> {
  for (const [name, outage] of [...world.outages]) {
    if (outage.device !== device) continue;
    await outage.lift();
    world.outages.delete(name);
  }
}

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
  loseServer: {
    fault: 'process-restart',
    boundary: 'API server',
    level: 'ordinary',
    contract:
      'One of two servers goes away for a release. It finishes what it was answering, and the next request reaches the other, which remembers none of it.',
  },
};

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
