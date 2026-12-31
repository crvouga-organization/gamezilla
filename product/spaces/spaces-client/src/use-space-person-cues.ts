import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useFeedback } from '@platform/ui-semantic-client/semantic-status';
import { type Accessor, onCleanup } from 'solid-js';

export const DEPARTURE_SETTLE_MS = 1_000;

export type PeopleReading = {
  readonly ids: readonly string[];
  readonly live: boolean;
  readonly selfId: string | null;
};

export type PeopleWatch = {
  readonly known: ReadonlySet<string> | undefined;
  readonly joined: readonly string[];
  readonly left: readonly string[];
};

export function watchPeople(
  known: ReadonlySet<string> | undefined,
  reading: PeopleReading
): PeopleWatch {
  if (!reading.live || reading.ids.length === 0) {
    return { known, joined: [], left: [] };
  }
  const others = new Set(reading.ids.filter((id) => id !== reading.selfId));
  if (known === undefined) return { known: others, joined: [], left: [] };
  return {
    known: others,
    joined: [...others].filter((id) => !known.has(id)),
    left: [...known].filter((id) => !others.has(id)),
  };
}

export function useSpacePersonCues(input: {
  readonly people: Accessor<readonly string[]>;
  readonly live: Accessor<boolean>;
  readonly selfId: Accessor<string | null>;
}): void {
  const cue = useFeedback();
  const timers = useTimers();
  const departing = new Map<string, unknown>();
  const settle = (id: string): boolean => {
    const pending = departing.get(id);
    if (pending === undefined) return false;
    timers.clearTimeout(pending);
    departing.delete(id);
    return true;
  };
  const depart = (id: string): void => {
    departing.set(
      id,
      timers.setTimeout(() => {
        departing.delete(id);
        cue('member-departed');
      }, DEPARTURE_SETTLE_MS)
    );
  };
  onCleanup(() => {
    for (const id of [...departing.keys()]) settle(id);
  });
  let known: ReadonlySet<string> | undefined;
  createSteadyEffect(
    () => ({
      ids: input.people(),
      live: input.live(),
      selfId: input.selfId(),
    }),
    (reading) => {
      const watch = watchPeople(known, reading);
      known = watch.known;
      const arrived = watch.joined.filter((id) => !settle(id));
      if (arrived.length > 0) cue('member-arrived');
      for (const id of watch.left) depart(id);
    }
  );
}
