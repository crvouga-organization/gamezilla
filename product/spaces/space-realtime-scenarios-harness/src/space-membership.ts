import type { SpacePlace } from './space-people';
import { HOST } from './space-people';

export type MembershipChange = {
  readonly id: string;
  readonly person: string;
  readonly change: 'joined' | 'left' | 'stopped';
  readonly by?: string;
};

export type SpaceMembership = {
  readonly people: () => readonly string[];
  readonly placeOf: (person: string) => SpacePlace;
  readonly stopped: () => boolean;
  readonly join: (person: string) => void;
  readonly leave: (person: string) => void;
  readonly remove: (person: string) => void;
  readonly stop: () => void;
  readonly waiting: () => readonly MembershipChange[];
  readonly delivered: () => readonly MembershipChange[];
  readonly deliverWaiting: (
    apply: (change: MembershipChange) => Promise<boolean>
  ) => Promise<void>;
};

export function createSpaceMembership(): SpaceMembership {
  const joined = new Set<string>();
  const changes: MembershipChange[] = [];
  const state = {
    stopped: false,
    delivered: 0,
    queue: Promise.resolve(),
  };
  const record = (change: Omit<MembershipChange, 'id'>): void => {
    changes.push({ ...change, id: `change-${String(changes.length + 1)}` });
  };
  const join = (person: string): void => {
    joined.add(person);
    record({ person, change: 'joined' });
  };
  const drain = async (
    apply: (change: MembershipChange) => Promise<boolean>
  ): Promise<void> => {
    for (const next of changes.slice(state.delivered)) {
      if (!(await apply(next))) break;
      state.delivered += 1;
    }
  };
  join(HOST);
  return {
    people: () => (state.stopped ? [] : [...joined].sort()),
    placeOf: (person) => {
      if (state.stopped || !joined.has(person)) return null;
      return person === HOST ? 'host' : 'guest';
    },
    stopped: () => state.stopped,
    join,
    leave: (person) => {
      joined.delete(person);
      record({ person, change: 'left' });
    },
    remove: (person) => {
      joined.delete(person);
      record({ person, change: 'left', by: HOST });
    },
    stop: () => {
      state.stopped = true;
      record({ person: HOST, change: 'stopped' });
    },
    waiting: () => changes.slice(state.delivered),
    delivered: () => changes.slice(0, state.delivered),
    deliverWaiting: (apply) => {
      const next = state.queue.then(() => drain(apply));
      state.queue = next.catch(() => undefined);
      return next;
    },
  };
}
