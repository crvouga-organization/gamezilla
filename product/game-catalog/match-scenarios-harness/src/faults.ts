import { present } from '@platform/assert-shared/present';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import type { FaultSpec } from '@platform/deterministic-scenario-shared/target';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import type {
  Action,
  CatalogAction,
} from '@platform/test-runtime-shared/effect';
import type { FaultSite } from '@platform/test-runtime-shared/fault-sites';
import type { Gen } from '@platform/test-runtime-shared/gen';
import {
  CONFLICTS_IN_A_ROW,
  LATE_BY_MS,
} from '@product/command-server-harness/command-faults';
import type { CallTrouble } from '@product/command-server-harness/room-calls';
import type {
  Saver,
  SaveTrouble,
} from '@product/command-server-harness/server-saves';
import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { anyOf } from '@product/game-scenarios-harness/draws';
import type { RequestTrouble } from './devices';
import { truthOf } from './game-ledger';
import type { Device } from './people';
import { DEVICES, deviceNamed } from './people';
import type { MatchWorld } from './world';

function devicesIn({ people }: MatchWorld): readonly Device[] {
  return DEVICES.filter(({ person }) => people.includes(person));
}

function anyDevice(suits: (world: MatchWorld, device: Device) => boolean) {
  return (world: MatchWorld): Gen<string> => {
    const suited = devicesIn(world).filter((device) => suits(world, device));
    return (rng) => anyOf(suited, rng).id;
  };
}

function isUndisturbed({ devices }: MatchWorld, device: Device): boolean {
  return devices.isOnline(device) && devices.expected(device) === null;
}

function someUndisturbed(world: MatchWorld): boolean {
  return devicesIn(world).some((device) => isUndisturbed(world, device));
}

function named(deviceId: string): Device {
  return present(deviceNamed(deviceId), `the device ${deviceId}`);
}

function nextRequest(
  name: string,
  trouble: RequestTrouble
): Action<MatchWorld, [string, number?]> {
  return defineAction<MatchWorld, [string, number?]>({
    name,
    weight: 0.6,
    enabled: someUndisturbed,
    sample: (world) => {
      const device = anyDevice(isUndisturbed)(world);
      return (rng) => [device(rng)];
    },
    act: ({ devices }, device, at) =>
      devices.expect(named(device), trouble, at),
  });
}

function nextRequestAfter(
  name: string,
  kind: 'request is late' | 'request arrives again'
): Action<MatchWorld, [string, number, number?]> {
  return defineAction<MatchWorld, [string, number, number?]>({
    name,
    weight: 0.6,
    enabled: someUndisturbed,
    sample: (world) => {
      const device = anyDevice(isUndisturbed)(world);
      return (rng) => [device(rng), anyOf(LATE_BY_MS, rng)];
    },
    act: ({ devices }, device, ms, at) =>
      devices.expect(named(device), { kind, ms }, at),
  });
}

const deviceGoesOffline = defineAction<MatchWorld, [string]>({
  name: 'deviceGoesOffline',
  weight: 0.4,
  enabled: (world) =>
    devicesIn(world).some((device) => world.devices.isOnline(device)),
  sample: anyDevice(({ devices }, device) => devices.isOnline(device)),
  act: ({ devices, faults }, device) => {
    const line = named(device);
    if (devices.isOnline(line)) {
      devices.disconnect(line);
      faults.visit('deviceGoesOffline', [device], true);
    }
  },
});

const deviceComesBack = defineAction<MatchWorld, [string]>({
  name: 'deviceComesBack',
  weight: 2,
  enabled: (world) =>
    devicesIn(world).some((device) => !world.devices.isOnline(device)),
  sample: anyDevice(({ devices }, device) => !devices.isOnline(device)),
  act: ({ devices }, device) => devices.reconnect(named(device)),
});

type SaveArgs = {
  readonly kind: Saver['kind'];
  readonly trouble: SaveTrouble;
};

function nextSave(
  name: string,
  { kind, trouble }: SaveArgs
): Action<MatchWorld, [number?]> {
  return defineAction<MatchWorld, [number?]>({
    name,
    weight: 0.5,
    enabled: ({ saves }) => saves.expected() === null,
    act: ({ saves }, at) => saves.expect(kind, trouble, 1, at),
  });
}

function nextConflicts(
  name: string,
  kind: Saver['kind']
): Action<MatchWorld, [number, number?]> {
  return defineAction<MatchWorld, [number, number?]>({
    name,
    weight: 0.8,
    enabled: ({ saves }) => saves.expected() === null,
    sample: () => (rng) => [anyOf(CONFLICTS_IN_A_ROW, rng)],
    act: ({ saves }, times, at) => saves.expect(kind, 'conflicts', times, at),
  });
}

const serverStopsAfterSaving = defineAction<MatchWorld, [number?]>({
  name: 'serverStopsAfterSaving',
  weight: 0.6,
  enabled: ({ server }) => !server.willStop(),
  act: ({ server }, at) => server.stopAfterSaving(at),
});

function nextRoomCall(
  name: string,
  trouble: CallTrouble
): Action<MatchWorld, [number?]> {
  return defineAction<MatchWorld, [number?]>({
    name,
    weight: 0.6,
    enabled: ({ calls }) => calls.expected() === null,
    act: ({ calls }, at) => calls.expect(trouble, at),
  });
}

const nextRoomCallIsLate = defineAction<MatchWorld, [number, number?]>({
  name: 'nextRoomCallIsLate',
  weight: 0.6,
  enabled: ({ calls }) => calls.expected() === null,
  sample: () => (rng) => [anyOf(LATE_BY_MS, rng)],
  act: ({ calls }, ms, at) => calls.expect({ kind: 'arrives late', ms }, at),
});

function openRooms({ ledger, rooms }: MatchWorld): readonly string[] {
  return ledger.lives
    .all()
    .map((life) => matchRoomTopic(truthOf(life).id))
    .filter((topic) => rooms.stateOf(topic) !== null);
}

const matchRoomRestarts = defineAction<MatchWorld, [number?]>({
  name: 'matchRoomRestarts',
  weight: 0.4,
  enabled: (world) => openRooms(world).length > 0,
  act: async (world, at) => {
    const topic = openRooms(world).at(at === undefined ? -1 : at - 1);
    if (topic === undefined) return;
    await world.rooms.restart(topic);
    world.faults.visit('matchRoomRestarts', at === undefined ? [] : [at], true);
  },
});

export const nextRequestArrivesAgain = nextRequestAfter(
  'nextRequestArrivesAgain',
  'request arrives again'
);

export const SEARCH_FAULTS = {
  nextRequestIsLost: nextRequest('nextRequestIsLost', {
    kind: 'request is lost',
  }),
  nextAnswerIsLost: nextRequest('nextAnswerIsLost', { kind: 'answer is lost' }),
  connectionBreaksAfterNextAnswer: nextRequest(
    'connectionBreaksAfterNextAnswer',
    {
      kind: 'connection breaks after the answer',
    }
  ),
  nextRequestIsLate: nextRequestAfter('nextRequestIsLate', 'request is late'),
  nextRequestArrivesAgain,
  deviceGoesOffline,
  deviceComesBack,
  nextSavesConflict: nextConflicts('nextSavesConflict', 'command'),
  nextSaveFails: nextSave('nextSaveFails', {
    kind: 'command',
    trouble: 'fails',
  }),
  nextSaveLosesItsAnswer: nextSave('nextSaveLosesItsAnswer', {
    kind: 'command',
    trouble: 'loses its answer',
  }),
  nextDeliveriesConflict: nextConflicts('nextDeliveriesConflict', 'delivery'),
  nextDeliveryFails: nextSave('nextDeliveryFails', {
    kind: 'delivery',
    trouble: 'fails',
  }),
  nextDeliveryLosesItsAnswer: nextSave('nextDeliveryLosesItsAnswer', {
    kind: 'delivery',
    trouble: 'loses its answer',
  }),
  serverStopsAfterSaving,
};

export const FAULT_ACTIONS: readonly CatalogAction<MatchWorld>[] = [
  ...Object.values(SEARCH_FAULTS),
  nextRoomCall('nextRoomCallFails', { kind: 'fails' }),
  nextRoomCall('nextRoomCallLosesItsAnswer', { kind: 'loses its answer' }),
  nextRoomCallIsLate,
  matchRoomRestarts,
];

const TO_THE_SERVER = 'device to server';
const TO_THE_DATABASE = 'server to database, in a command';
const FROM_THE_OUTBOX = 'server to database, in an outbox delivery';
const TO_THE_ROOM = 'server to match room';

export const MATCH_FAULTS: Readonly<Record<string, FaultSpec>> = {
  nextRequestIsLost: {
    fault: 'failed-request',
    boundary: TO_THE_SERVER,
    level: 'ordinary',
    contract:
      'A request can fail before it arrives; the device sends the same command again.',
  },
  nextAnswerIsLost: {
    fault: 'delayed-acknowledgement',
    boundary: TO_THE_SERVER,
    level: 'ordinary',
    contract:
      'A command can take effect although its answer never arrives, so the device sends it again.',
  },
  connectionBreaksAfterNextAnswer: {
    fault: 'disconnect',
    boundary: TO_THE_SERVER,
    level: 'ordinary',
    contract:
      'A device can lose its connection at any moment, also right after an answer.',
  },
  nextRequestIsLate: {
    fault: 'latency',
    boundary: TO_THE_SERVER,
    level: 'ordinary',
    contract:
      'A request can be on its way for seconds while another device is faster.',
  },
  nextRequestArrivesAgain: {
    fault: 'message-duplication',
    boundary: TO_THE_SERVER,
    level: 'ordinary',
    contract:
      'A device that waited too long sends its command again, and the first request can still arrive.',
  },
  deviceGoesOffline: {
    fault: 'disconnect',
    boundary: TO_THE_SERVER,
    level: 'ordinary',
    contract: 'A device can be without a connection for any time.',
  },
  nextSavesConflict: {
    fault: 'transaction-failure',
    boundary: TO_THE_DATABASE,
    level: 'ordinary',
    contract:
      'A transaction can be refused because another one was faster; the server runs the command again.',
  },
  nextSaveFails: {
    fault: 'persistence-failure',
    boundary: TO_THE_DATABASE,
    level: 'ordinary',
    contract:
      'The connection to the database can be lost before the commit; nothing is saved.',
  },
  nextSaveLosesItsAnswer: {
    fault: 'delayed-acknowledgement',
    boundary: TO_THE_DATABASE,
    level: 'harsh',
    contract:
      'The connection to the database can be lost after the commit; the server does not know that it was saved.',
  },
  nextDeliveriesConflict: {
    fault: 'transaction-failure',
    boundary: FROM_THE_OUTBOX,
    level: 'ordinary',
    contract:
      'The transaction of a delivery can be refused because another one was faster; the event is delivered later.',
  },
  nextDeliveryFails: {
    fault: 'persistence-failure',
    boundary: FROM_THE_OUTBOX,
    level: 'ordinary',
    contract:
      'The connection to the database can be lost during a delivery; the event is delivered later.',
  },
  nextDeliveryLosesItsAnswer: {
    fault: 'delayed-acknowledgement',
    boundary: FROM_THE_OUTBOX,
    level: 'harsh',
    contract: 'A delivery can be saved although the server never hears of it.',
  },
  serverStopsAfterSaving: {
    fault: 'process-restart',
    boundary: 'server, between the commit and the first delivery',
    level: 'harsh',
    contract:
      'A server can be stopped as soon as its change is saved; the round of every minute delivers what it left.',
  },
  nextRoomCallFails: {
    fault: 'failed-request',
    boundary: TO_THE_ROOM,
    level: 'ordinary',
    contract: 'A call to a room can fail before it arrives.',
  },
  nextRoomCallLosesItsAnswer: {
    fault: 'delayed-acknowledgement',
    boundary: TO_THE_ROOM,
    level: 'harsh',
    contract:
      'A call can take effect in a room although the server never hears the answer.',
  },
  nextRoomCallIsLate: {
    fault: 'message-reordering',
    boundary: TO_THE_ROOM,
    level: 'ordinary',
    contract:
      'A call can be on its way for seconds, and a call sent after it can arrive first.',
  },
  matchRoomRestarts: {
    fault: 'process-restart',
    boundary: 'match room process',
    level: 'harsh',
    contract:
      'A room can be evicted without warning and starts again from storage.',
  },
};

const LONGEST_WAIT_MS = 7 * 24 * 60 * 60_000;
const MOST_MOVES_BEHIND = 3;
const LONGEST_WORD = 600;

function isWord(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= LONGEST_WORD
  );
}

function isWait(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value > 0 &&
    value <= LONGEST_WAIT_MS
  );
}

function isMovesBehind(value: unknown): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MOST_MOVES_BEHIND
  );
}

function acceptsFault(
  { boundary }: FaultSpec,
  args: ScenarioStep['args']
): boolean {
  if (boundary !== TO_THE_SERVER) return args.every(isWait);
  return deviceNamed(args[0] ?? null) !== null && args.slice(1).every(isWait);
}

export function acceptsStep({ action, args }: ScenarioStep): boolean {
  const fault = MATCH_FAULTS[action];
  if (fault) return acceptsFault(fault, args);
  const [first, second, third] = args;
  if (first === undefined) return true;
  if (typeof first === 'number') return isWait(first);
  if (typeof first !== 'string' || deviceNamed(first) === null) return false;
  if (second === undefined) return true;
  if (typeof second === 'number') return isWait(second);
  return isWord(second) && (third === undefined || isMovesBehind(third));
}

export function eligibleFault(
  world: MatchWorld,
  { action, args }: ScenarioStep
) {
  if (MATCH_FAULTS[action]?.boundary !== TO_THE_SERVER) return true;
  const device = deviceNamed(args[0] ?? null);
  if (!device || !world.devices.isOnline(device)) return false;
  return (
    action === 'deviceGoesOffline' || world.devices.expected(device) === null
  );
}

function endpoints(world: MatchWorld, placement: 'initial' | 'after') {
  const offline: FaultSite[] = devicesIn(world)
    .filter((device) => world.devices.isOnline(device))
    .map(({ id }) => ({ args: [id], placement }));
  const restart: FaultSite[] = openRooms(world).map((_, index) => ({
    args: [index + 1],
    placement,
  }));
  return { offline, restart };
}

export function watchMatchFaults(world: MatchWorld, initial?: 'initial') {
  const before = initial
    ? endpoints(world, initial)
    : { offline: [], restart: [] };
  const finish = world.faults.watch(...Object.keys(MATCH_FAULTS));
  return () => {
    const sites = finish();
    const after = endpoints(world, 'after');
    return {
      ...sites,
      deviceGoesOffline: [
        ...before.offline,
        ...after.offline,
        ...(sites['deviceGoesOffline'] ?? []),
      ],
      matchRoomRestarts: [
        ...before.restart,
        ...after.restart,
        ...(sites['matchRoomRestarts'] ?? []),
      ],
    };
  };
}
