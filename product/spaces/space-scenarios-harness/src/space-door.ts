import {
  createFaultSlot,
  type FaultRecorder,
} from '@platform/test-runtime-shared/fault-sites';
import type { Timers } from '@platform/test-runtime-shared/resting-timers';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { LATE_BY_MS, pauseOf } from './room-calls';
import type { SpaceRecord } from './space-record';

type Rights = readonly string[];
type ReadRights = () => Promise<Rights>;

export type LookAgain = (first: Rights, read: ReadRights) => Promise<Rights>;

export type SpaceDoor = {
  readonly knock: (person: string) => void;
  readonly rightsOf: (person: string, read: ReadRights) => Promise<Rights>;
  readonly delayNext: (ms: number, at?: number) => void;
  readonly willDelay: () => boolean;
  readonly onTheWay: () => number;
  readonly calm: () => void;
  readonly cameInAsMembers: ReadonlySet<string>;
};

const DELAYS = LATE_BY_MS.map((ms) => ({
  action: 'nextAdmissionIsLate',
  args: [ms],
}));

export function createSpaceDoor(args: {
  readonly timers: Timers;
  readonly faults: FaultRecorder;
  readonly record: SpaceRecord;
  readonly lookAgain: LookAgain;
}): SpaceDoor {
  const { record, lookAgain } = args;
  const pause = pauseOf(args.timers);
  const delay = createFaultSlot<number>(args.faults);
  const state = { onTheWay: 0 };
  const knocking = new Set<string>();
  const cameInAsMembers = new Set<string>();
  const firstLooks = new Map<string, Rights>();
  const admit = async (person: string, read: ReadRights): Promise<Rights> => {
    if (!delay.pending()) delay.offer('admissions', DELAYS);
    const delayed = delay.take();
    const wasMember = record.isMember(person);
    const rights = await read();
    const isMember = wasMember || record.isMember(person);
    if (isMember && rights.includes(PERMISSION.spacesParticipate))
      cameInAsMembers.add(person);
    else cameInAsMembers.delete(person);
    firstLooks.set(person, rights);
    if (!delayed) return rights;
    delayed.fire();
    state.onTheWay += 1;
    await pause(delayed.value);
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
    delayNext: (ms, at) =>
      delay.expect(ms, { action: 'nextAdmissionIsLate', args: [ms] }, at),
    willDelay: () => delay.pending() !== null,
    onTheWay: () => state.onTheWay,
    calm: delay.calm,
    cameInAsMembers,
  };
}
