import { assert } from '@platform/assert-shared/singleton';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { BrowserThread } from './browser-thread';

export type Pace = {
  readonly messageMs: number;
  readonly lockMs: number;
  readonly storageMs: number;
  readonly startMs: number;
  readonly isUneven?: boolean;
};

export const EVEN_PACE: Pace = {
  messageMs: 1,
  lockMs: 1,
  storageMs: 1,
  startMs: 4,
};

export const PACES = {
  even: EVEN_PACE,
  'slow messages': { ...EVEN_PACE, messageMs: 30 },
  'slow locks': { ...EVEN_PACE, lockMs: 30 },
  'slow storage': { ...EVEN_PACE, storageMs: 30 },
  'slow starts': { ...EVEN_PACE, startMs: 1_500 },
  uneven: {
    messageMs: 30,
    lockMs: 30,
    storageMs: 10,
    startMs: 60,
    isUneven: true,
  },
} as const satisfies Record<string, Pace>;

export type PaceName = keyof typeof PACES;

export function isPaceName(name: string): name is PaceName {
  return Object.hasOwn(PACES, name);
}

export const PACE_NAMES: readonly PaceName[] =
  Object.keys(PACES).filter(isPaceName);

export type Lasts = () => number;

export type Rhythm = {
  readonly message: (channel: string) => Lasts;
  readonly lock: Lasts;
  readonly storage: Lasts;
  readonly start: Lasts;
};

const SHARE_WITHOUT_DELAY = 0.5;

function unevenly(mostMs: number, rng: Rng): Lasts {
  assert.positiveInteger(mostMs, 'something that takes time takes some');
  return () => {
    const isSwift = rng.next() < SHARE_WITHOUT_DELAY;
    return isSwift ? 1 : 1 + Math.floor(rng.next() * mostMs);
  };
}

export function rhythmOf(pace: Pace, rng: Rng): Rhythm {
  const lasts = (mostMs: number, what: string): Lasts =>
    pace.isUneven === true ? unevenly(mostMs, rng.fork(what)) : () => mostMs;
  return {
    message: (channel) => lasts(pace.messageMs, `messages ${channel}`),
    lock: lasts(pace.lockMs, 'locks'),
    storage: lasts(pace.storageMs, 'storage'),
    start: lasts(pace.startMs, 'starts'),
  };
}

export type Arrivals = (arrive: () => void) => void;

export function inOrder(thread: BrowserThread, lasts: Lasts): Arrivals {
  const onTheWay: (() => void)[] = [];
  return (arrive) => {
    onTheWay.push(arrive);
    thread.later(() => onTheWay.shift()?.(), lasts());
  };
}
