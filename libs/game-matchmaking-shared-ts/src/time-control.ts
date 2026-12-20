export type ClockSpeed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';

export type MultiplayerRatingPool =
  | ClockSpeed
  | 'game'
  | `${string}:${ClockSpeed | 'game'}`;

export const MULTIPLAYER_SPEEDS: readonly ClockSpeed[] = [
  'bullet',
  'blitz',
  'rapid',
  'classical',
  'daily',
];

export type TimeControl = {
  readonly id: string;
  readonly minutes: number;
  readonly incrementSeconds: number;
  readonly speed: MultiplayerRatingPool;
  readonly daysPerMove: number;
};

const MINUTES_PER_DAY = 24 * 60;

function control(
  minutes: number,
  incrementSeconds: number,
  speed: MultiplayerRatingPool
): TimeControl {
  return {
    id: `${String(minutes)}+${String(incrementSeconds)}`,
    minutes,
    incrementSeconds,
    speed,
    daysPerMove: 0,
  };
}

function daily(daysPerMove: number): TimeControl {
  return {
    id: dailyTimeControlId(daysPerMove),
    minutes: daysPerMove * MINUTES_PER_DAY,
    incrementSeconds: 0,
    speed: 'daily',
    daysPerMove,
  };
}

export function dailyTimeControlId(daysPerMove: number): string {
  return `${String(daysPerMove)}d`;
}

export const TIME_CONTROLS: readonly TimeControl[] = [
  control(1, 0, 'bullet'),
  control(2, 1, 'bullet'),
  control(3, 0, 'blitz'),
  control(3, 2, 'blitz'),
  control(5, 0, 'blitz'),
  control(5, 3, 'blitz'),
  control(10, 0, 'rapid'),
  control(10, 5, 'rapid'),
  control(15, 10, 'rapid'),
  control(30, 0, 'classical'),
  control(30, 20, 'classical'),
  daily(1),
  daily(3),
  daily(7),
];

export const MAX_INCREMENT_SECONDS = 30;

function speedForDuration(seconds: number): ClockSpeed {
  if (seconds < 180) return 'bullet';
  if (seconds < 480) return 'blitz';
  return seconds < 1500 ? 'rapid' : 'classical';
}

const liveMinutes = new Set(
  TIME_CONTROLS.filter((c) => c.daysPerMove === 0).map((c) => c.minutes)
);
const clocks = new Map(TIME_CONTROLS.map((c) => [c.id, c]));
for (const minutes of liveMinutes) {
  for (let seconds = 0; seconds <= MAX_INCREMENT_SECONDS; seconds++) {
    const clock = control(
      minutes,
      seconds,
      speedForDuration(minutes * 60 + seconds * 40)
    );
    if (!clocks.has(clock.id)) clocks.set(clock.id, clock);
  }
}
export const ADJUSTABLE_CLOCKS: readonly TimeControl[] = [...clocks.values()];

export const DEFAULT_TIME_CONTROL = '5+0';

export function timeControlOf(
  id: string | null | undefined
): TimeControl | null {
  const plain = id?.split('/').at(-1);
  const found = clocks.get(plain ?? '');
  if (found === undefined) return null;
  return id?.includes('/')
    ? {
        ...found,
        id,
        speed: `${id.split('/')[0]}:${found.speed}`,
      }
    : found;
}

export function gameSpeed(
  controlPrefix: string,
  speed: MultiplayerRatingPool
): MultiplayerRatingPool {
  return controlPrefix === ''
    ? speed
    : `${controlPrefix.slice(0, -1)}:${speed}`;
}

export function startingMs(id: string | null | undefined): number {
  return (timeControlOf(id)?.minutes ?? 0) * 60_000;
}

export function incrementMs(id: string | null | undefined): number {
  return (timeControlOf(id)?.incrementSeconds ?? 0) * 1000;
}

export function daysPerMoveOf(id: string | null | undefined): number {
  return timeControlOf(id)?.daysPerMove ?? 0;
}

export function isDailyTimeControl(id: string | null | undefined): boolean {
  return daysPerMoveOf(id) > 0;
}

export function timeControlKey(id: string): string {
  return id.replace('+', '-');
}
