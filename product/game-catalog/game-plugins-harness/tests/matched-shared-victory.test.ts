import { expect, test } from 'bun:test';
import { gameRecord } from '@product/game-matchmaking-client/game-record';
import type { MultiplayerGame } from '@product/game-matchmaking-shared/game-state';
import { matchRoomGameSchema } from '@product/game-matchmaking-shared/match-room';
import { isTurnHarnessGame } from '@product/game-session-harness/harness-game';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import sql from '@platform/sql-shared/sql';
import {
  leaderboardOf,
  MATCHED_GAMES,
  type ServerMatch,
  shownToPerson,
  startServerMatch,
} from './matched-server-fixture';
import { present } from './present-value';

const LONGEST_GAME = 20;

const MATCHES = [
  {
    game: 'Word Tiles for three',
    clock: 'word-tiles-3/5+3',
    seed: 9,
    scores: '-9,-11,-9',
    winners: ['alice', 'carol'],
    sides: ['white', 'red'],
    shared: 'white,red',
    moves: 6,
  },
  {
    game: 'Word Tiles for four',
    clock: 'word-tiles-4/5+3',
    seed: 318,
    scores: '-13,-10,-10,-10',
    winners: ['bob', 'carol', 'dave'],
    sides: ['black', 'red', 'blue'],
    shared: 'black,red,blue',
    moves: 6,
  },
] as const;

async function passToTheEnd(match: ServerMatch): Promise<MultiplayerGame> {
  for (let ply = 0; ply < LONGEST_GAME; ply += 1) {
    const game = await match.stored();
    if (game.outcome !== 'ongoing') return game;
    await match.play('pass');
  }
  throw new Error('the match does not end');
}

function ratingChanges(game: MultiplayerGame) {
  return {
    alice: game.white_rating_diff,
    bob: game.black_rating_diff,
    carol: game.red_rating_diff,
    dave: game.blue_rating_diff,
  };
}

function recordedResult(game: MultiplayerGame) {
  const { id } = MATCHED_GAMES.forPosition(game.fen);
  const read = HARNESS_GAMES.filter(isTurnHarnessGame).find(
    ({ shared }) => shared.id === id
  )?.readRecord;
  const names = { white: 'alice', black: 'bob', red: 'carol', blue: 'dave' };
  const record = present(gameRecord(game, names, MATCHED_GAMES), 'a record');
  return present(read, `the record reader of ${id}`)(record).result;
}

async function publishedWinners({ db }: ServerMatch, revision: number) {
  const events = await db.query(sql<{ payload: unknown }>`
    SELECT payload FROM outbox_events WHERE type = 'chess-match/game-changed'`);
  return events
    .map(({ payload }) =>
      matchRoomGameSchema.parse(
        typeof payload === 'string' ? JSON.parse(payload) : payload
      )
    )
    .find((game) => game.revision === revision)?.winners;
}

test.each(MATCHES)(
  'a matched game of $game that ends in a tie for the best score is won by everybody who shares it and nobody else',
  async ({ clock, seed, scores, winners, sides, shared, moves }) => {
    await using match = await startServerMatch(clock, seed);
    const ended = await passToTheEnd(match);
    expect(ended.fen).toContain(scores);
    expect(ended).toMatchObject({
      outcome: 'draw',
      winners: shared,
      turn: '',
      revision: moves,
    });
    expect(await publishedWinners(match, moves)).toBe(shared);
    expect(recordedResult(ended)).toEqual([...sides]);

    const won = (person: string) => winners.some((each) => each === person);
    for (const person of match.people)
      expect(await shownToPerson(match, person)).toEqual({
        record: { finished: 1, won: won(person) ? 1 : 0, drawn: 0 },
        history: [won(person) ? 'won' : 'lost'],
        profile: { matches: 1, wins: won(person) ? 1 : 0 },
      });
    expect(await leaderboardOf(match)).toEqual(
      expect.arrayContaining(
        match.people.map((person) => ({
          person,
          games: 1,
          wins: won(person) ? 1 : 0,
          rank: won(person) ? 1 : winners.length + 1,
        }))
      )
    );
    const changes = Object.entries(ratingChanges(ended)).filter(([person]) =>
      match.people.includes(person)
    );
    expect(
      changes.map(([person, change]) => [person, Math.sign(change ?? 0)])
    ).toEqual(match.people.map((person) => [person, won(person) ? 1 : -1]));
  }
);
