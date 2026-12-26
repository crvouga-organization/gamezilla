import { createNoopLogger } from '@platform/logger-shared/logger';
import { defineAction } from '@platform/test-runtime-shared/define-action';
import {
  dailyDayOf,
  UTC_DAY_MS,
} from '@platform/turn-game-shared/daily-puzzles';
import type { BundledPuzzlePack } from '@platform/turn-game-shared/game-puzzle-packs';
import { SeedBuiltInPacks } from '@product/puzzle-catalogue-server/seed-built-in-packs';
import {
  changeAttemptFor,
  restartAttemptFor,
  startAttemptFor,
} from './attempt-actions';
import type { ContentHarness } from './content-system';
import {
  DAILY_PUZZLE_GAMES,
  type DailyPuzzleGame,
  dailyRevisionOn,
  harnessDay,
} from './daily-puzzle-day';
import { EXAMPLE_DAILY_PUZZLES } from './example-app-rules';

const FIRST_DAY = dailyDayOf(8);
const NOON_MS = UTC_DAY_MS / 2;
const MINUTE_MS = 60_000;

const DAILY_PACK: BundledPuzzlePack = {
  id: 'daily-examples',
  title: 'Daily examples',
  description: '',
  puzzles: EXAMPLE_DAILY_PUZZLES.map((id) => ({
    id,
    title: `Day ${id}`,
    description: '',
    difficulty: 'Easy',
    definition: 'target:2',
    witness: ['step2'],
  })),
};

function moveTo(s: ContentHarness, ms: number): void {
  s.session.scheduler.clock.set(ms);
}

async function startDaily(
  s: ContentHarness,
  clientId: string,
  day: number,
  game?: DailyPuzzleGame
): Promise<void> {
  const revision = await dailyRevisionOn(s, clientId, day, game);
  await startAttemptFor(s, clientId, {
    title: '',
    revisionId: revision.id,
  });
}

async function finishDaily(
  s: ContentHarness,
  clientId: string,
  hint: boolean
): Promise<void> {
  await changeAttemptFor(s, clientId, {
    kind: 'play',
    action: 'step2',
    ...(hint ? { hint: true } : {}),
  });
}

type DailySolve = {
  readonly daysAgo?: number;
  readonly game?: DailyPuzzleGame;
  readonly hint?: boolean;
};

async function solveDailyFor(
  s: ContentHarness,
  clientId: string,
  args: DailySolve = {}
): Promise<void> {
  await startDaily(s, clientId, harnessDay(s) - (args.daysAgo ?? 0), args.game);
  await finishDaily(s, clientId, args.hint === true);
}

export const offerDailyPuzzles = defineAction({
  pool: false,
  name: 'offerDailyPuzzles',
  act: async (s: ContentHarness) => {
    moveTo(s, FIRST_DAY * UTC_DAY_MS + NOON_MS);
    await new SeedBuiltInPacks(s.server.db, {
      clock: s.session.ports.clock,
      logger: createNoopLogger(),
      pubsub: null,
    }).run(
      DAILY_PUZZLE_GAMES.map((gameId) => ({
        gameId,
        rulesVersion: s.content.rulesVersion,
        packs: [DAILY_PACK],
      }))
    );
    for (const id of [...s.clients.keys()])
      await s.node(id).restart({ preserveLocalDb: true });
  },
});

export const nextUtcDay = defineAction({
  pool: false,
  name: 'nextUtcDay',
  act: (s: ContentHarness, days: number) => {
    moveTo(s, (harnessDay(s) + days) * UTC_DAY_MS + NOON_MS);
  },
});

export const afterMidnight = defineAction({
  pool: false,
  name: 'afterMidnight',
  act: (s: ContentHarness, minutes: number) => {
    moveTo(s, (harnessDay(s) + 1) * UTC_DAY_MS + minutes * MINUTE_MS);
  },
});

export const startDailyPuzzle = defineAction({
  pool: false,
  name: 'startDailyPuzzle',
  act: (s: ContentHarness, clientId: string) =>
    startDaily(s, clientId, harnessDay(s)),
});

export const finishDailyPuzzle = defineAction({
  pool: false,
  name: 'finishDailyPuzzle',
  act: (s: ContentHarness, clientId: string) => finishDaily(s, clientId, false),
});

export const solveDailyPuzzle = defineAction({
  pool: false,
  name: 'solveDailyPuzzle',
  act: solveDailyFor,
});

export const solveDailyPuzzleAgain = defineAction({
  pool: false,
  name: 'solveDailyPuzzleAgain',
  act: async (s: ContentHarness, clientId: string) => {
    await restartAttemptFor(s, clientId);
    await finishDaily(s, clientId, false);
  },
});

export const DAILY_PUZZLE_ACTIONS = [
  offerDailyPuzzles,
  nextUtcDay,
  afterMidnight,
  startDailyPuzzle,
  finishDailyPuzzle,
  solveDailyPuzzle,
  solveDailyPuzzleAgain,
] as const;
