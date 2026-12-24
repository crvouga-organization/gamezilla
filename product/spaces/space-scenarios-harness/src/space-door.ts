import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { Timers } from '@platform/test-runtime-shared/resting-timers';
import { pauseOf } from './room-calls';
import type { SpaceRecord } from './space-record';

type Rights = readonly string[];
type ReadRights = () => Promise<Rights>;

export type LookAgain = (first: Rights, read: ReadRights) => Promise<Rights>;

export type SpaceDoor = {
  readonly knock: (person: string) => void;
  readonly rightsOf: (person: string, read: ReadRights) => Promise<Rights>;
  readonly delayNext: (ms: number) => void;
  readonly willDelay: () => boolean;
  readonly onTheWay: () => number;
  readonly calm: () => void;
  readonly cameInAsMembers: ReadonlySet<string>;
};

type DoorState = { delayMs: number | null; onTheWay: number };

export function createSpaceDoor(args: {
  readonly timers: Timers;
  readonly record: SpaceRecord;
  readonly lookAgain: LookAgain;
}): SpaceDoor {
  const { record, lookAgain } = args;
  const pause = pauseOf(args.timers);
  const state: DoorState = { delayMs: null, onTheWay: 0 };
  const knocking = new Set<string>();
  const cameInAsMembers = new Set<string>();
  const firstLooks = new Map<string, Rights>();
  const admit = async (person: string, read: ReadRights): Promise<Rights> => {
    const { delayMs } = state;
    state.delayMs = null;
    const wasMember = record.isMember(person);
    const rights = await read();
    const isMember = wasMember || record.isMember(person);
    if (isMember && rights.includes(PERMISSION.spacesParticipate))
      cameInAsMembers.add(person);
    else cameInAsMembers.delete(person);
    firstLooks.set(person, rights);
    if (delayMs === null) return rights;
    state.onTheWay += 1;
    await pause(delayMs);
    state.onTheWay -= 1;
    return rights;
  };
  return {
    knock: (person) => {
      knocking.add(person);
    },
    rightsOf: (person, read) =>
      knocking.delete(person)
        ? admit(person, read)
        : lookAgain(firstLooks.get(person) ?? [], read),
    delayNext: (ms) => {
      state.delayMs = ms;
    },
    willDelay: () => state.delayMs !== null,
    onTheWay: () => state.onTheWay,
    calm: () => {
      state.delayMs = null;
    },
    cameInAsMembers,
  };
}
