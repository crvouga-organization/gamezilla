const TICKS_BETWEEN_LOOKS_AT_LEAST = 2;
export const TICKS_BETWEEN_LOOKS_AT_MOST = 20;
const QUIET_TICKS_PER_TICK = 5;

export type LookSchedule = {
  readonly somethingHappened: () => void;
  readonly isDue: (ticksForEveryone: number) => boolean;
};

export function createLookSchedule(): LookSchedule {
  let quietTicks = 0;
  let waited = 0;
  return {
    somethingHappened: () => {
      quietTicks = 0;
    },
    isDue: (ticksForEveryone) => {
      quietTicks += 1;
      waited += 1;
      const wanted = Math.max(
        TICKS_BETWEEN_LOOKS_AT_LEAST,
        Math.floor(quietTicks / QUIET_TICKS_PER_TICK),
        ticksForEveryone
      );
      if (waited < Math.min(wanted, TICKS_BETWEEN_LOOKS_AT_MOST)) return false;
      waited = 0;
      return true;
    },
  };
}
