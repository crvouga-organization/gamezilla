import { expect, test } from 'bun:test';
import {
  dailyPackProgress,
  dailyPackPuzzle,
} from '@libs/game-puzzle-client-ts/content-daily-puzzle';
import { platformEditions } from '@libs/game-puzzle-shared-ts/bundled-content';
import type { ContentLibrary } from '@libs/game-puzzle-shared-ts/content-library';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import { present } from './present-value';

for (const { gameId, packs } of GAME_PUZZLE_PACKS) {
  test(`${gameId} rotates published boards at midnight UTC independently of download order and saved credit`, async () => {
    const definition = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
    await definition?.turnGame?.rules.prepare?.();
    const game = present(definition?.puzzleContent, gameId);
    const { documents, revisions } = platformEditions(gameId, game, packs);
    const content = { documents, revisions, drafts: [] };
    const midnight = Date.UTC(2026, 11, 20);
    const today = (changes: Partial<ContentLibrary> = {}) =>
      dailyPackPuzzle({ ...content, ...changes }, gameId, game, midnight);
    const daily = present(today(), 'daily puzzle');
    const yesterday = present(
      dailyPackPuzzle(content, gameId, game, midnight - 1),
      'previous puzzle'
    );
    expect(yesterday.puzzle.id).not.toBe(daily.puzzle.id);
    expect(
      dailyPackPuzzle(content, gameId, game, midnight + 86_399_999)
    ).toEqual(daily);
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
    const completion = {
      id: 'solve',
      owner_id: 'alice',
      puzzle_id: daily.puzzle.document_id,
      puzzle_revision_id: daily.puzzle.id,
      attempt_id: 'earlier',
      position_id: 'end',
      statistics: '{}',
      deleted_at: null,
    };
    const play = { attempts: [], positions: [], completions: [completion] };
    expect(dailyPackProgress(daily, content, play, game)).toEqual({
      resume: false,
      solved: true,
    });
    expect(dailyPackProgress(yesterday, content, play, game).solved).toBe(
      false
    );
  });
}
