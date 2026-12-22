import { SeedPlatformPacks } from '@libs/game-puzzle-server-ts/seed-platform-packs';
import { bundledDocumentId } from '@libs/game-puzzle-shared-ts/bundled-content';
import { readContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import { createNoopLogger } from '@pkgs/logger-shared-ts/logger';
import {
  dailyDayOf,
  dailyPuzzleIdOf,
  UTC_DAY_MS,
  utcDayOf,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import type { BundledPuzzlePack } from '@pkgs/turn-game-shared-ts/puzzle-content';
import {
  changeAttemptFor,
  restartAttemptFor,
  startAttemptFor,
} from './attempt-actions';
import { contentClient } from './content-actions';
import type { ContentHarness } from './content-system';
import { EXAMPLE_DAILY_PUZZLES } from './example-app-rules';

const FIRST_DAY = dailyDayOf(8);
const NOON_MS = UTC_DAY_MS / 2;
const MINUTE_MS = 60_000;
export const DAILY_GAMES = ['counting', 'other-counting'] as const;
export type DailyGame = (typeof DAILY_GAMES)[number];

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

export function harnessDay(s: ContentHarness): number {
  return utcDayOf(s.session.ports.clock.now());
}

function moveTo(s: ContentHarness, ms: number): void {
  s.session.scheduler.clock.set(ms);
}

function dailyPuzzleId(s: ContentHarness, day: number): string {
  const id = dailyPuzzleIdOf(s.content.daily ?? [], day);
  if (id === null) throw new Error('The example game has no puzzle that day');
  return id;
}

export async function dailyRevisionOn(
  s: ContentHarness,
  clientId: string,
  day: number,
  game: DailyGame = 'counting'
) {
  const documentId = bundledDocumentId(game, dailyPuzzleId(s, day));
  const library = await readContentLibrary(contentClient(s, clientId).db);
  const revision = library.revisions.find(
    (entry) => entry.document_id === documentId
  );
  if (revision === undefined)
    throw new Error('The daily puzzle has not reached this device');
  return revision;
}

async function startDaily(
  s: ContentHarness,
  clientId: string,
  day: number,
  game?: DailyGame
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
  readonly game?: DailyGame;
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
  name: 'offerDailyPuzzles',
  act: async (s: ContentHarness) => {
    moveTo(s, FIRST_DAY * UTC_DAY_MS + NOON_MS);
    await new SeedPlatformPacks(s.server.db, {
      clock: s.session.ports.clock,
      logger: createNoopLogger(),
      pubsub: null,
    }).run(
      DAILY_GAMES.map((gameId) => ({
        gameId,
        rulesVersion: s.content.rulesVersion,
        packs: [DAILY_PACK],
      }))
    );
    for (const id of s.clients.keys())
      await s.node(id).restart({ preserveLocalDb: true });
  },
});

export const nextUtcDay = defineAction({
  name: 'nextUtcDay',
  act: (s: ContentHarness, days: number) => {
    moveTo(s, (harnessDay(s) + days) * UTC_DAY_MS + NOON_MS);
  },
});

export const afterMidnight = defineAction({
  name: 'afterMidnight',
  act: (s: ContentHarness, minutes: number) => {
    moveTo(s, (harnessDay(s) + 1) * UTC_DAY_MS + minutes * MINUTE_MS);
  },
});

export const startDailyPuzzle = defineAction({
  name: 'startDailyPuzzle',
  act: (s: ContentHarness, clientId: string) =>
    startDaily(s, clientId, harnessDay(s)),
});

export const finishDailyPuzzle = defineAction({
  name: 'finishDailyPuzzle',
  act: (s: ContentHarness, clientId: string) => finishDaily(s, clientId, false),
});

export const solveDailyPuzzle = defineAction({
  name: 'solveDailyPuzzle',
  act: solveDailyFor,
});

export const solveDailyPuzzleAgain = defineAction({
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
