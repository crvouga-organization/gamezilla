import { expect, test } from 'bun:test';
import {
  dailyPuzzleIdOf,
  utcDayOf,
} from '@platform/turn-game-shared/daily-puzzles';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { GAME_PUZZLE_PACKS } from '@product/game-plugins-shared/game-puzzle-packs';
import {
  puzzlePackDailyPick,
  puzzlePackDailyResumes,
} from '@product/game-puzzle-client/puzzle-pack-daily';
import { builtInEditions } from '@product/game-puzzle-shared/bundled-content';
import type { PuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { present } from './present-value';

const MIDNIGHT = Date.UTC(2026, 11, 20);

async function shippedDaily(
  gameId: string,
  packs: (typeof GAME_PUZZLE_PACKS)[number]['packs']
) {
  const definition = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
  await definition?.turnGame?.rules.prepare?.();
  const game = present(definition?.puzzlePacks, gameId);
  const at = (library: Omit<PuzzlePacksLibrary, 'drafts'>, now = MIDNIGHT) =>
    puzzlePackDailyPick(
      { ...library, drafts: [] },
      gameId,
      game,
      utcDayOf(now)
    );
  const shipped = builtInEditions(gameId, game, packs);
  return { game, at, shipped, daily: present(at(shipped), 'daily puzzle') };
}

for (const { gameId, packs } of GAME_PUZZLE_PACKS) {
  test(`${gameId} changes its daily at midnight UTC and follows the calendar`, async () => {
    const { game, at, shipped, daily } = await shippedDaily(gameId, packs);
    const yesterday = present(at(shipped, MIDNIGHT - 1), 'previous puzzle');
    expect(yesterday.puzzle.id).not.toBe(daily.puzzle.id);
    expect(at(shipped, MIDNIGHT + 86_399_999)).toEqual(daily);
    expect(daily.puzzle.document_id).toBe(
      `bundled:${gameId}:${dailyPuzzleIdOf(present(game.daily, 'daily'), utcDayOf(MIDNIGHT))}`
    );
  });

  test(`${gameId} keeps its daily when packs are added, moved or read in another order`, async () => {
    const { game, at, shipped, daily } = await shippedDaily(gameId, packs);
    const added = {
      id: 'aaa-new-pack',
      title: 'New',
      description: '',
      puzzles: [{ ...present(packs[0]?.puzzles[0], 'puzzle'), id: 'aaa-new' }],
    };
    for (const release of [
      [added, ...packs],
      packs.toReversed(),
      [...packs, added],
    ])
      expect(at(builtInEditions(gameId, game, release))?.puzzle.id).toBe(
        daily.puzzle.id
      );
    expect(
      at({ ...shipped, revisions: shipped.revisions.toReversed() })
    ).toEqual(daily);
  });

  test(`${gameId} offers no other puzzle when today's is missing, broken or withdrawn`, async () => {
    const { at, shipped, daily } = await shippedDaily(gameId, packs);
    const partial = shipped.revisions.filter(
      (row) => row.id !== daily.puzzle.id
    );
    expect(at({ ...shipped, revisions: partial })).toBeNull();
    const invalid = [...partial, { ...daily.puzzle, definition: '' }];
    expect(at({ ...shipped, revisions: invalid })).toBeNull();
    const withdrawn = shipped.documents.map((doc) =>
      doc.id === daily.pack.document_id
        ? { ...doc, status: 'withdrawn' as const }
        : doc
    );
    expect(at({ ...shipped, documents: withdrawn })?.pack.id).not.toBe(
      daily.pack.id
    );
  });

  test(`${gameId} resumes only a try started on the day`, async () => {
    const { game, shipped, daily } = await shippedDaily(gameId, packs);
    const attempt = (startedAt: number) => ({
      attempts: [
        {
          id: 'try',
          owner_id: 'alice',
          puzzle_id: daily.puzzle.document_id,
          source_id: daily.puzzle.id,
          game_id: gameId,
          mode: 'ordinary' as const,
          pack_revision_id: daily.pack.id,
          current_position_id: 'start',
          activity_order: 1,
          rules_version: game.rulesVersion,
          deleted_at: null,
          created_at: new Date(startedAt).toISOString(),
          updated_at: new Date(startedAt).toISOString(),
        },
      ],
      positions: [],
      completions: [],
    });
    const resumes = (startedAt: number) =>
      puzzlePackDailyResumes(
        daily,
        { ...shipped, drafts: [] },
        attempt(startedAt),
        game
      );
    expect(resumes(MIDNIGHT)).toBe(true);
    expect(resumes(MIDNIGHT - 1)).toBe(false);
  });
}
