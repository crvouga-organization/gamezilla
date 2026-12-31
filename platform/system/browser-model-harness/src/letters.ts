import type { CatalogAction } from '@platform/test-runtime-shared/effect';
import { gen } from '@platform/test-runtime-shared/fast-check';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import fc from 'fast-check';
import type { OnTheWay } from './messages';

export const MOST_LETTERS = 14;
export const MOST_DECISIONS = 12;
const OF_ONE_SAVE = 5;
const LETTERS_WITHIN_MS = 600;
const DECISIONS_WITHIN_MS = 2_000;
const MOST_EVENTS = 10_000;

export type Decides = (data: unknown) => boolean;

export type Letters = {
  readonly count: { sent: number; decisions: number };
  readonly counted: (onTheWay: OnTheWay) => OnTheWay;
};

type World = {
  readonly session: Session;
  readonly browser: { readonly letters: Letters };
};

const idOf = (data: unknown): unknown =>
  typeof data === 'object' && data !== null && 'id' in data ? data.id : null;

export function countLetters(decides: Decides): Letters {
  const count = { sent: 0, decisions: 0 };
  const asked = new Set<unknown>();
  const isAboutDecision = (data: unknown): boolean => {
    if (!decides(data)) return asked.delete(idOf(data));
    asked.add(idOf(data));
    return true;
  };
  return {
    count,
    counted: (onTheWay) => (data) => {
      count.sent += 1;
      if (isAboutDecision(data)) count.decisions += 1;
      return onTheWay(data);
    },
  };
}

async function waitUntil(
  { session }: World,
  isReached: () => boolean,
  withinMs: number
): Promise<void> {
  const { clock, underlying } = session.scheduler;
  const untilMs = clock.now() + withinMs;
  for (let events = 0; events < MOST_EVENTS && !isReached(); events += 1) {
    const next = Math.min(underlying.nextDueAt() ?? untilMs, untilMs);
    await session.advanceTime(Math.max(0, next - clock.now()));
    if (next === untilMs) return;
  }
}

async function letPass(
  world: World,
  letters: number,
  decisions: number
): Promise<void> {
  const { count } = world.browser.letters;
  const last = { sent: count.sent + letters, decided: count.decisions };
  await waitUntil(world, () => count.sent >= last.sent, LETTERS_WITHIN_MS);
  await waitUntil(
    world,
    () => count.decisions >= last.decided + decisions,
    DECISIONS_WITHIN_MS
  );
}

const none = fc.constant(0);
const AT_ONCE = fc.tuple(none, none);
const AFTER_LETTERS = fc.tuple(
  fc.oneof(
    none,
    fc.integer({ min: 1, max: OF_ONE_SAVE }),
    fc.integer({ min: 1, max: MOST_LETTERS })
  ),
  none
);
const AFTER_DECISIONS = fc.tuple(
  none,
  fc.integer({ min: 1, max: MOST_DECISIONS })
);

export type Amid<W> = {
  readonly work: (world: W) => boolean;
  readonly decisions: (world: W) => boolean;
};

export function amidLetters<W extends World>(
  action: CatalogAction<W>,
  amid: Amid<W>
): CatalogAction<W> {
  const whenOf = (world: W) => {
    if (amid.decisions(world))
      return fc.oneof(AFTER_LETTERS, AFTER_DECISIONS, AFTER_DECISIONS);
    return amid.work(world) ? AFTER_LETTERS : AT_ONCE;
  };
  return {
    ...action,
    sample: async (world) => {
      const sampled = await action.sample?.(world);
      const when = gen(whenOf(world));
      return (rng) => [sampled?.(rng), when(rng)].flat(2);
    },
    act: async (world, ...how) => {
      const [at, thenMs, letters = 0, decisions = 0] = how;
      await letPass(world, Number(letters), Number(decisions));
      await action.act(world, at, thenMs);
    },
  };
}
