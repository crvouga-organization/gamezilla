// @io-wall-ok platform
import { AsyncLocalStorage } from 'node:async_hooks';

function isDraw(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value < 1;
}

export function chosenRoomDraws(random: () => number) {
  const chosen = new Map<string, number[]>();
  const calledRoom = new AsyncLocalStorage<string>();
  return {
    random: (): number =>
      chosen.get(calledRoom.getStore() ?? '')?.shift() ?? random(),
    during: <T>(topic: string, run: () => T): T => calledRoom.run(topic, run),
    choose: (topic: string, draws: unknown): boolean => {
      if (topic === '' || !Array.isArray(draws) || !draws.every(isDraw))
        return false;
      chosen.set(topic, [...draws]);
      return true;
    },
  };
}
