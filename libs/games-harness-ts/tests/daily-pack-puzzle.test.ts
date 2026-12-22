import { expect, test } from 'bun:test';
import {
  dailyPackPuzzle,
  dailyPackResumes,
} from '@libs/game-puzzle-client-ts/content-daily-puzzle';
import { platformEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import {
  dailyPuzzleIdOf,
  utcDayOf,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { present } from './present-value';

for (const { gameId, packs } of GAME_PUZZLE_PACKS) {
  test(`${gameId} rotates published boards at midnight UTC independently of download order, and resumes only that day's tries`, async () => {
    const definition = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
    await definition?.turnGame?.rules.prepare?.();
    const game = present(definition?.puzzleContent, gameId);
    const { documents, revisions } = platformEditions(gameId, game, packs);
    const content = { documents, revisions, drafts: [] };
    const midnight = Date.UTC(2026, 11, 20);
    const today = (changes: Partial<ContentLibrary> = {}) =>
      dailyPackPuzzle(
        { ...content, ...changes },
        gameId,
        game,
        utcDayOf(midnight)
      );
    const daily = present(today(), 'daily puzzle');
    const yesterday = present(
      dailyPackPuzzle(content, gameId, game, utcDayOf(midnight - 1)),
      'previous puzzle'
    );
    expect(yesterday.puzzle.id).not.toBe(daily.puzzle.id);
    expect(
      dailyPackPuzzle(content, gameId, game, utcDayOf(midnight + 86_399_999))
    ).toEqual(daily);
    expect(daily.puzzle.document_id).toBe(
      `bundled:${gameId}:${dailyPuzzleIdOf(present(game.daily, 'daily'), utcDayOf(midnight))}`
    );
    const added = {
      id: 'aaa-new-pack',
      title: 'New',
      description: '',
      puzzles: [{ ...present(packs[0]?.puzzles[0], 'puzzle'), id: 'aaa-new' }],
    };
    for (const shipped of [
      [added, ...packs],
      packs.toReversed(),
      [...packs, added],
    ])
      expect(
        dailyPackPuzzle(
          { ...platformEditions(gameId, game, shipped), drafts: [] },
          gameId,
          game,
          utcDayOf(midnight)
        )?.puzzle.id
      ).toBe(daily.puzzle.id);
    expect(today({ revisions: revisions.toReversed() })).toEqual(daily);
    const partial = revisions.filter((row) => row.id !== daily.puzzle.id);
    expect(today({ revisions: partial })).toBeNull();
    const invalid = [...partial, { ...daily.puzzle, definition: '' }];
    expect(today({ revisions: invalid })).toBeNull();
    const withdrawn = documents.map((doc) =>
      doc.id === daily.pack.document_id
        ? { ...doc, status: 'withdrawn' as const }
        : doc
    );
    expect(today({ documents: withdrawn })?.pack.id).not.toBe(daily.pack.id);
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
    expect(dailyPackResumes(daily, content, attempt(midnight), game)).toBe(
      true
    );
    expect(dailyPackResumes(daily, content, attempt(midnight - 1), game)).toBe(
      false
    );
  });
}
