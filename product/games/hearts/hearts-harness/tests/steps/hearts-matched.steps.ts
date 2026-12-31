import { expect } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import { givenMatchedStanding } from '@product/game-matchmaking-harness/matched-game-fixtures';
import {
  computerHolds,
  everyoneHoldsTheirSeat,
  onlySeatLeft,
  ratingChanges,
  seatOf,
  seeksOpponent,
} from '@product/game-matchmaking-harness/matched-game-seats';
import {
  command,
  gameCommand,
  groupBoards,
  groupMatchedGame,
  matchedGameOf,
  move,
  ownerOf,
} from '@product/game-matchmaking-harness/matched-game-world';
import { passMultiplayerTime } from '@product/game-matchmaking-harness/multiplayer-time';
import { givenGameSpace } from '@product/game-matchmaking-harness/opponent-seeking';
import { heartsGameShared } from '@product/hearts-shared/hearts-game';
import {
  decodeHearts,
  encodeHearts,
} from '@product/hearts-shared/hearts-position';
import { HEARTS_SIDES } from '@product/hearts-shared/seating';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;
const LEFT = 'hearts-matched:left';
const SECOND_MS = 1_000;
const CARDS_IN_A_DEAL = 52;
const LAST_DEAL = 13;
const NEAR_THE_END = 99;
const FAR_AHEAD = 15;

type Person = (typeof PEOPLE)[number];
type MatchedGame = Awaited<ReturnType<typeof matchedGameOf>>;

async function personWithTurn(
  w: HarnessWorld,
  game: MatchedGame
): Promise<Person> {
  for (const person of PEOPLE)
    if ((await ownerOf(w, person)) === game.turn) return person;
  throw new Error('nobody has the turn');
}

function personWhoLeft(w: HarnessWorld): Person {
  const left = w.memo.get(LEFT);
  return present(
    PEOPLE.find((person) => person === left),
    'the player who left'
  );
}

const others = (w: HarnessWorld): readonly Person[] =>
  PEOPLE.filter((person) => person !== personWhoLeft(w));

function cardFor(w: HarnessWorld, game: MatchedGame): Promise<string> {
  return w.s.read(async (s) => {
    const side = seatOf(game, game.turn);
    const [held] = await s.harness.serverSql.sqlClient.query(sql<{
      hand: string;
    }>`SELECT hand FROM chess_multiplayer_hands
      WHERE game_id = ${game.id} AND side = ${side} AND deleted_at IS NULL`);
    return present(
      heartsGameShared.registration.capabilities['vs-bot']?.bots.choose?.(
        game.fen,
        'medium',
        () => 0,
        present(held, 'the hand of the side to play').hand
      ),
      'a card to play'
    );
  });
}

async function playNextCard(w: HarnessWorld): Promise<MatchedGame> {
  const game = await matchedGameOf(w);
  const person = await personWithTurn(w, game);
  const reply = await move(w, person, await cardFor(w, game));
  expect(reply.result.ok).toBe(true);
  return groupBoards(w, PEOPLE, (next) => next.revision > game.revision);
}

async function stopPlaying(w: HarnessWorld): Promise<void> {
  w.memo.set(LEFT, await personWithTurn(w, await matchedGameOf(w)));
}

async function letTurnRunOut(w: HarnessWorld): Promise<MatchedGame> {
  await w.s.apply(passMultiplayerTime, 31 * SECOND_MS);
  return groupBoards(w, PEOPLE, (game) => !everyoneHoldsTheirSeat(game));
}

async function standInPlays(w: HarnessWorld): Promise<MatchedGame> {
  const owner = await ownerOf(w, personWhoLeft(w));
  const game = await groupBoards(w, PEOPLE, (next) =>
    computerHolds(next, owner)
  );
  expect(onlySeatLeft(game)).toBe(seatOf(game, owner));
  return game;
}

async function reachLastDeal(w: HarnessWorld): Promise<void> {
  const game = await matchedGameOf(w);
  const left = seatOf(game, await ownerOf(w, personWhoLeft(w)));
  const ahead = HEARTS_SIDES.find((side) => side !== left);
  const fen = encodeHearts({
    ...present(decodeHearts(game.fen), 'the Hearts position'),
    deal: LAST_DEAL,
    scores: HEARTS_SIDES.map((side) =>
      side === ahead ? FAR_AHEAD : NEAR_THE_END
    ),
  });
  await w.s.apply(givenMatchedStanding, 'alice', { gameId: game.id, fen });
  await groupBoards(w, PEOPLE, (next) => next.fen === fen);
}

Given('Alice, Bob, Carol and Dave have a matched game of Hearts', async (w) => {
  await groupMatchedGame(w, {
    people: async (world, people) => {
      for (const person of people) {
        await world.s.apply(signInWithGoogle, person);
        await world.s.apply(givenGameSpace, person);
      }
    },
    participants: PEOPLE,
    timeControl: 'hearts/play',
  });
});

Given('the player whose turn it is has stopped playing', stopPlaying);
Given('{int} seconds have passed since the turn began', (w, seconds: number) =>
  w.s.apply(passMultiplayerTime, seconds * SECOND_MS)
);
Given('a stand-in is playing for a player who left', async (w) => {
  await stopPlaying(w);
  await letTurnRunOut(w);
});
Given('the player who left is seeking other people', async (w) => {
  const reply = await gameCommand(w, personWhoLeft(w), 'findNewChessOpponent');
  expect(reply.result.ok).toBe(true);
  await w.s.until((s) => seeksOpponent(s, personWhoLeft(w)));
});
Given('every player has played a card', async (w) => {
  for (const _person of PEOPLE) await playNextCard(w);
});

When('{int} seconds pass', (w, seconds: number) =>
  w.s.apply(passMultiplayerTime, seconds * SECOND_MS)
);
When('the player whose turn it is plays a card', playNextCard);
When('the player who left takes back their side', async (w) => {
  const reply = await gameCommand(
    w,
    personWhoLeft(w),
    'takeMultiplayerSeatBack'
  );
  expect(reply.result.ok).toBe(true);
});
When('the player who left tries to take back their side', async (w) => {
  const reply = await gameCommand(
    w,
    personWhoLeft(w),
    'takeMultiplayerSeatBack'
  );
  expect(reply.result.ok).toBe(false);
});
When('a player resigns the matched game', async (w) => {
  w.memo.set(LEFT, 'carol');
  const game = await matchedGameOf(w, 'carol');
  const reply = await command(w, 'carol', 'resignMultiplayer', {
    gameId: game.id,
  });
  expect(reply.result.ok).toBe(true);
});
When('the other three play the Hearts game to its end', async (w) => {
  const left = await ownerOf(w, personWhoLeft(w));
  await reachLastDeal(w);
  for (let card = 0; card < CARDS_IN_A_DEAL; card += 1) {
    const game = await matchedGameOf(w);
    if (game.outcome !== 'ongoing') return;
    if (game.turn !== left) {
      await playNextCard(w);
      continue;
    }
    await w.s.apply(passMultiplayerTime, 2 * SECOND_MS);
    await groupBoards(w, PEOPLE, (next) => next.revision > game.revision);
  }
});

Then('a stand-in has played a card for the player who left', async (w) => {
  const game = await standInPlays(w);
  expect(game.revision).toBe(1);
});
Then('a stand-in still plays for the player who left', standInPlays);
Then('the other three players are still playing', async (w) => {
  const game = await groupBoards(w, PEOPLE);
  expect(game.outcome).toBe('ongoing');
  for (const person of others(w))
    expect(computerHolds(game, await ownerOf(w, person))).toBe(false);
});
Then('every player still has their own side', async (w) => {
  const game = await groupBoards(w, PEOPLE, everyoneHoldsTheirSeat);
  expect(game.outcome).toBe('ongoing');
});
Then(
  'the player who left has lost and does not share a win with the others',
  async (w) => {
    const game = await groupBoards(
      w,
      PEOPLE,
      (next) => next.outcome !== 'ongoing'
    );
    const left = seatOf(game, await ownerOf(w, personWhoLeft(w)));
    expect((game.winners ?? game.outcome).split(',')).not.toContain(left);
    expect(game.outcome).not.toBe('aborted');
    const changes = ratingChanges(game);
    const lost = present(
      changes.find((entry) => entry.side === left),
      'the change of the player who left'
    );
    expect(lost.change).toBeLessThan(0);
    for (const entry of changes)
      expect(entry.change).toBeGreaterThanOrEqual(lost.change);
  }
);
