import type { Timers } from '@platform/clock-shared/types';

const BEAT_MS = 4_000;
const BEATS_BETWEEN_PINGS = 5;
const BEATS_TO_ANSWER = 2;

export type ConnectionWatch = {
  readonly closed: () => void;
  readonly stop: () => void;
};

export function watchConnection(args: {
  readonly timers: Timers;
  readonly ping: () => void;
  readonly silentFor: (ms: number) => boolean;
  readonly reachable: () => boolean;
  readonly close: () => void;
  readonly reopen: () => void;
}): ConnectionWatch {
  const { timers, ping, silentFor, reachable, close, reopen } = args;
  let open = true;
  let beats = 0;
  const reopenWhenReachable = (): void => {
    if (!reachable()) return;
    open = true;
    beats = 0;
    reopen();
  };
  const beat = (): void => {
    if (!open) {
      reopenWhenReachable();
      return;
    }
    beats += 1;
    if (beats % BEATS_BETWEEN_PINGS === 0) ping();
    const answerDue =
      beats > BEATS_BETWEEN_PINGS &&
      beats % BEATS_BETWEEN_PINGS === BEATS_TO_ANSWER;
    if (!answerDue) return;
    if (!silentFor(BEATS_TO_ANSWER * BEAT_MS)) return;
    open = false;
    close();
  };
  const interval = timers.setInterval(beat, BEAT_MS);
  return {
    closed: () => {
      open = false;
    },
    stop: () => timers.clearInterval(interval),
  };
}
