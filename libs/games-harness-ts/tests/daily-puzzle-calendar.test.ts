import { expect, test } from 'bun:test';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { GAME_PUZZLE_PACKS } from '@libs/games-shared-ts/game-puzzle-packs';
import {
  type DailyPuzzles,
  dailyDayOf,
  dailyPuzzleIdOf,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { present } from './present-value';

function dailyOf(gameId: string): DailyPuzzles {
  const game = GAME_DEFINITIONS.find((entry) => entry.id === gameId);
  return present(
    game?.puzzleContent?.daily ?? game?.turnGame?.capabilities.puzzles?.daily,
    `${gameId} daily puzzles`
  );
}

function digest(ids: readonly string[]): string {
  return new Bun.CryptoHasher('sha256')
    .update(ids.join('\n'))
    .digest('hex')
    .slice(0, 16);
}

const dayOne = (daily: DailyPuzzles, number: number) =>
  dailyPuzzleIdOf(daily, dailyDayOf(number));

const SHIPPED = [
  {
    gameId: 'chess',
    length: 446,
    digest: 'd87020a8980cbcb3',
    days: ['03naU', '02zuS', '01TRg'],
  },
  {
    gameId: 'numberlink',
    length: 1059,
    digest: '3f4bc2128d4de810',
    days: [
      'numberlink-ribbons-01',
      'numberlink-towers-01',
      'numberlink-nine-squares-01',
    ],
  },
  {
    gameId: 'sokoban',
    length: 1092,
    digest: 'f7eaed0cfaad9ed5',
    days: [
      'sokoban-packing-01',
      'sokoban-sorting-01',
      'sokoban-boxoban-medium-3-01',
    ],
  },
  {
    gameId: 'word-tiles',
    length: 144,
    digest: '9284513add922a2b',
    days: [
      'parallel-plays-01',
      'high-value-letters-01',
      'midgame-relays-01',
    ],
  },
] as const;

test.each(SHIPPED)(
  'the daily calendar of $gameId stays what it was when it shipped',
  (shipped) => {
    const daily = dailyOf(shipped.gameId);
    const first = present(daily[0], 'first season');
    expect([1, 2, 3].map((number) => dayOne(daily, number))).toEqual([
      ...shipped.days,
    ]);
    expect(first.puzzleIds).toHaveLength(shipped.length);
    expect(digest(first.puzzleIds)).toBe(shipped.digest);
  }
);

test.each([...GAME_PUZZLE_PACKS])(
  'every shipped puzzle of $gameId has one day before any comes back',
  ({ gameId, packs }) => {
    const shipped = packs.flatMap((pack) =>
      pack.puzzles.map((puzzle) => puzzle.id)
    );
    const named = present(dailyOf(gameId)[0], 'first season').puzzleIds;
    const known = new Set(shipped);
    expect(named.filter((id) => !known.has(id))).toEqual([]);
    expect(new Set(named).size).toBe(shipped.length);
  }
);
