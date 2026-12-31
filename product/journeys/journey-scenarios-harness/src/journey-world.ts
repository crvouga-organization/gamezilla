import { present } from '@platform/assert-shared/present';
import {
  createFaultRecorder,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { AppParts } from '@product/test-world-harness/app-parts';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { Begun } from './belief';
import { MOST_UNDER_WAY } from './belief';
import type { Device, Member } from './cast';
import { DEVICES, memberOn } from './cast';
import type { JourneyModel, SpaceFacts } from './journey-model';
import { createJourneyModel, memberHere } from './journey-model';
import type { Survey } from './survey';

const EVERYONE_HEARS_WITHIN_MS = 30_000;

type Trouble = {
  readonly device: Device;
  readonly command: string;
  readonly doing: string;
  readonly message: string;
};

export type OutageKind =
  | 'offline'
  | 'room lost'
  | 'requests fail'
  | 'requests wait'
  | 'answers get lost'
  | 'files get lost'
  | 'put away'
  | 'asleep';

type Outage = {
  readonly device: Device | 'everyone';
  readonly kind: OutageKind;
  readonly lift: () => Promise<void>;
};

export type Answer = 'accepted' | 'refused' | 'unknown';

export type Outcome = {
  readonly device: Device;
  readonly effects: readonly Begun[];
  readonly answer: Answer;
};

export type JourneyWorld = {
  readonly start: unknown;
  readonly faults: FaultRecorder;
  readonly model: JourneyModel;
  readonly outages: Map<string, Outage>;
  readonly slowPhones: Set<Device>;
  readonly servers: { running: number };
  readonly files: { delivery: AppParts | null };
  readonly trouble: Trouble[];
  readonly seen: { survey: Survey | null; patienceMs: number };
  readonly hands: {
    turn: Promise<void>;
    command: string;
    waiting: number;
    undecided: Outcome[];
    readonly impossible: string[];
  };
};

const worlds = new WeakMap<object, JourneyWorld>();

export function openWorld(s: ProductHarness, start: unknown): JourneyWorld {
  const world: JourneyWorld = {
    start,
    faults: createFaultRecorder(),
    model: createJourneyModel(),
    outages: new Map(),
    slowPhones: new Set(),
    servers: { running: s.harness.serverIds().length },
    files: { delivery: null },
    trouble: [],
    seen: { survey: null, patienceMs: EVERYONE_HEARS_WITHIN_MS },
    hands: {
      turn: Promise.resolve(),
      command: '',
      waiting: 0,
      undecided: [],
      impossible: [],
    },
  };
  worlds.set(s.harness, world);
  return world;
}

export function worldOf(s: ProductHarness): JourneyWorld {
  return present(worlds.get(s.harness), 'the world of this scenario');
}

export function bePatient({ seen }: JourneyWorld, extraMs: number): void {
  seen.patienceMs = Math.max(
    seen.patienceMs,
    EVERYONE_HEARS_WITHIN_MS + extraMs
  );
}

export function outagesOf(
  { outages }: Pick<JourneyWorld, 'outages'>,
  device: Device
): readonly Outage[] {
  return [...outages.values()].filter(
    (outage) => outage.device === device || outage.device === 'everyone'
  );
}

export function isDisturbed(
  world: Pick<JourneyWorld, 'model' | 'outages'>,
  device: Device
): boolean {
  return (
    world.model.devices[device].app === 'closed' ||
    outagesOf(world, device).length > 0
  );
}

export function isInUse(
  { model }: Pick<JourneyWorld, 'model'>,
  device: Device
): boolean {
  const { app } = model.devices[device];
  return app !== 'closed' && app !== 'away';
}

export function isOnline(world: JourneyWorld, device: Device): boolean {
  return (
    isInUse(world, device) &&
    outagesOf(world, device).every(({ kind }) => kind !== 'offline')
  );
}

export function isHosting(
  world: Pick<JourneyWorld, 'model' | 'outages'>,
  space: SpaceFacts
): boolean {
  return [...space.openOn].some(
    (device) =>
      memberHere(world.model, device) === space.host &&
      world.model.devices[device].app === 'open' &&
      !isDisturbed(world, device)
  );
}

export function mayBeBack(world: JourneyWorld, member: Member): boolean {
  return DEVICES.some((device) =>
    world.model.devices[device].holder
      .possible()
      .some((holder) => memberOn(device, holder) === member)
  );
}

export function mayChooseMore({ hands }: JourneyWorld): boolean {
  const unanswered = hands.undecided.filter(
    ({ effects }) => effects.length > 0
  );
  return unanswered.length < MOST_UNDER_WAY;
}
