import { present } from '@platform/assert-shared/present';
import type { ScenarioStep } from '@platform/deterministic-scenario-shared/scenario';
import {
  injectFrame,
  sendingClients,
  watchRoomInjections,
} from '@platform/room-harness/connection-faults';
import { EFFECTIVE_ACTIONS } from '@platform/room-harness/effective-actions';
import { connected } from '@platform/room-harness/observations';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import { gen } from '@platform/test-runtime-shared/fast-check';
import {
  RACE_VIEWERS,
  submitRaceInput,
} from '@product/game-session-harness/live-network-system';
import { decode } from '@product/game-session-harness/network-race';
import type { SimulationSnapshotPayload } from '@product/game-simulation-shared/simulation-messages';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import fc from 'fast-check';
import type { RaceSide } from './race-record';
import { RACE_PLAYERS, RACE_SIDES } from './race-record';
import type { RaceWorld } from './race-world';

const HIGHEST_CHOICE = 69;
const LOWEST_FORGERY = 90;
const HIGHEST_FORGERY = 99;

const steering = fc.integer({ min: 0, max: HIGHEST_CHOICE });

function sidesThatCanSteer({ race, record }: RaceWorld): readonly RaceSide[] {
  return RACE_SIDES.filter((side) => {
    const player = RACE_PLAYERS[side];
    return (
      race.stale.get(player) === false &&
      record.isRacing(player) &&
      race.connections.has(player)
    );
  });
}

const steer = defineAction<RaceWorld, [RaceSide, number]>({
  name: 'steer',
  weight: 10,
  enabled: (world) => sidesThatCanSteer(world).length > 0,
  sample: (world) =>
    gen(fc.tuple(fc.constantFrom(...sidesThatCanSteer(world)), steering)),
  act: ({ race, record }, side, value) => {
    const player = RACE_PLAYERS[side];
    const { replica } = present(race.connections.get(player), 'a player');
    record.choosing(side, value, () => replica.control(side, value));
  },
});

const FORGERIES = ['another side', 'used sequence', 'earlier epoch'] as const;
type Forgery = {
  readonly by: string;
  readonly side: RaceSide;
  readonly kind: (typeof FORGERIES)[number];
};
type ForgedInput = Forgery & { readonly value: number };

function runOf(epoch: string): string {
  return epoch.slice(0, epoch.lastIndexOf(':'));
}

function usedNumber(
  { record }: RaceWorld,
  { epoch, state }: SimulationSnapshotPayload,
  side: RaceSide
): number {
  const race = decode(state);
  const latest = race === null ? undefined : record.counted(side, race).at(-1);
  return latest !== undefined && runOf(latest.epoch) === runOf(epoch)
    ? latest.sequence
    : 0;
}

function forgeriesBy(world: RaceWorld, by: string): readonly Forgery[] {
  const { race, kit, record } = world;
  const state = kit.clients.get(by)?.snapshot();
  const snapshot = race.snapshots.get(by);
  if (state === undefined || snapshot === undefined) return [];
  if (SpaceDeviceControlAttr.controls.from(state)[by] === undefined) return [];
  const possible: Readonly<
    Record<Forgery['kind'], (side: RaceSide) => boolean>
  > = {
    'another side': (side) => RACE_PLAYERS[side] !== by,
    'used sequence': (side) =>
      RACE_PLAYERS[side] === by && usedNumber(world, snapshot, side) > 0,
    'earlier epoch': (side) =>
      RACE_PLAYERS[side] === by && record.earlierEpochs(by).length > 0,
  };
  return RACE_SIDES.flatMap((side) =>
    FORGERIES.filter((kind) => possible[kind](side)).map((kind) => ({
      by,
      side,
      kind,
    }))
  );
}

function forgeries(world: RaceWorld): readonly Forgery[] {
  return connected(world).flatMap((viewer) => forgeriesBy(world, viewer));
}

const forgeInput = defineAction<RaceWorld, [ForgedInput]>({
  name: 'forgeInput',
  weight: 2,
  enabled: (world) => forgeries(world).length > 0,
  sample: (world) =>
    gen(
      fc
        .tuple(
          fc.constantFrom(...forgeries(world)),
          fc.integer({ min: LOWEST_FORGERY, max: HIGHEST_FORGERY })
        )
        .map(([forgery, value]) => ({ ...forgery, value }))
    ),
  act: (world, frame) => {
    const { by, side, kind, value } = frame;
    if (!forgeriesBy(world, by).some((f) => f.side === side && f.kind === kind))
      return;
    const snapshot = present(
      world.race.snapshots.get(by),
      'a snapshot to forge from'
    );
    const { epoch, tick } = snapshot;
    const used = usedNumber(world, snapshot, side);
    injectFrame(world, 'forgeInput', frame, () =>
      submitRaceInput(world, by, {
        side,
        value,
        tick: tick + 2,
        sequence: kind === 'used sequence' ? used : used + 1_000,
        epoch:
          kind === 'earlier epoch'
            ? present(world.record.earlierEpochs(by).at(-1), 'an earlier epoch')
            : epoch,
      })
    );
  },
});

const reloadDevice = defineAction<RaceWorld, [string]>({
  name: 'reloadDevice',
  enabled: (world) => !world.kit.isServerCrashed(),
  sample: () => gen(fc.constantFrom(...RACE_VIEWERS)),
  act: async ({ kit, race, record }, viewer) => {
    race.connections.get(viewer)?.dispose();
    record.left(viewer);
    await kit.node(viewer).crash();
    await kit.node(viewer).restart();
    race.watchRace(viewer);
    kit.faultFired('reloadDevice', [viewer]);
  },
});

const FORGED_VALUES = Array.from(
  { length: HIGHEST_FORGERY - LOWEST_FORGERY + 1 },
  (_, i) => LOWEST_FORGERY + i
);

export const watchRaceFaults = watchRoomInjections<RaceWorld>({
  reloadDevice: ({ kit }) =>
    kit.isServerCrashed() ? [] : RACE_VIEWERS.map((viewer) => [viewer]),
  forgeInput: (world) =>
    sendingClients(world)
      .filter((viewer) => world.clients.get(viewer)?.isSynced())
      .flatMap((viewer) => forgeriesBy(world, viewer))
      .flatMap((forgery) =>
        FORGED_VALUES.map((value) => [{ ...forgery, value }])
      ),
});

const HOW_OFTEN: Readonly<Record<string, number>> = {
  pauseNetwork: 0.4,
  resumeNetwork: 2,
  down: 0.4,
  disconnect: 0.6,
  connect: 3,
  asymmetricLink: 0.4,
  setFaults: 0.4,
  partition: 0.4,
  serverCrash: 0.4,
  serverKill: 0.8,
  serverRestart: 4,
  restoreNetwork: 2,
};

const CONNECTION_ACTIONS = EFFECTIVE_ACTIONS.flatMap((action) => {
  const times = HOW_OFTEN[action.name];
  if (times === undefined) return [];
  return [
    {
      ...action,
      weight: async (world: RaceWorld) => times * (await action.weight(world)),
    },
  ];
});

export const RACE_ACTIONS = [
  steer,
  forgeInput,
  reloadDevice,
  ...CONNECTION_ACTIONS,
];

export function acceptsRaceStep({ action, args }: ScenarioStep): boolean {
  if (action !== 'steer') return true;
  const [, value] = args;
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= HIGHEST_CHOICE
  );
}
