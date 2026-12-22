import type { NoteGameSessionSeats } from '@libs/game-session-sub-shared-ts/game-session-seats';
import { useOptionalTimers } from '@pkgs/clock-client-ts/solid';
import { type Accessor, createEffect, createMemo } from 'solid-js';

const OTHERS_WAIT_MS = 1_500;

export type SeatsNoteDue = {
  readonly note: NoteGameSessionSeats;
  readonly leads: boolean;
};

export function useSendSeatsNote(
  latest: Accessor<SeatsNoteDue | null>,
  send: (note: NoteGameSessionSeats) => void
): void {
  const timers = useOptionalTimers();
  const due = createMemo(latest, {
    equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  let noted = '';
  createEffect(due, (next) => {
    if (next === null) return undefined;
    const key = JSON.stringify(next.note);
    if (key === noted) return undefined;
    const sendNow = () => {
      noted = key;
      send(next.note);
    };
    if (timers === undefined || next.leads) {
      sendNow();
      return undefined;
    }
    const handle = timers.setTimeout(sendNow, OTHERS_WAIT_MS);
    return () => timers.clearTimeout(handle);
  });
}
