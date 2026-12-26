import { expect } from 'bun:test';
import {
  command,
  gameCommand,
  groupBoards,
  groupMatchedGame,
  matchedGameOf,
  move,
  ownerOf,
} from '@libs/game-matchmaking-harness-ts/matched-game-world';
import { multiplayerView } from '@libs/game-matchmaking-harness-ts/multiplayer-reads';
import { passMultiplayerTime } from '@libs/game-matchmaking-harness-ts/multiplayer-time';
import { givenGameSpace } from '@libs/game-matchmaking-harness-ts/opponent-seeking';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { standInSides } from '@libs/game-matchmaking-shared-ts/game-state';
import { computerPlays } from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import {
  multiplayerSideOf,
  multiplayerSides,
} from '@libs/game-matchmaking-shared-ts/multiplayer-roster';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { Given, Then, When } from '@libs/harness-ts/define';
import type { HarnessWorld } from '@libs/harness-ts/spec-world';
import { heartsGameShared } from '@libs/hearts-shared-ts/hearts-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import sql from '@pkgs/sql-root-shared-ts/sql';

const PEOPLE = ['alice', 'bob', 'carol', 'dave'] as const;
const LEFT = 'hearts-matched:left';
const SECOND_MS = 1_000;
const CARDS_IN_A_DEAL = 52;

type Person = (typeof PEOPLE)[number];

async function personWithTurn(
  w: HarnessWorld,
  game: MultiplayerGame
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

function cardFor(w: HarnessWorld, game: MultiplayerGame): Promise<string> {
  return w.s.read(async (s) => {
    const side = present(
      multiplayerSideOf(game, game.turn),
      'the side to play'
    );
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

async function playNextCard(w: HarnessWorld): Promise<MultiplayerGame> {
  const game = await matchedGameOf(w);
  const person = await personWithTurn(w, game);
  const reply = await move(w, person, await cardFor(w, game));
  expect(reply.result.ok).toBe(true);
  return groupBoards(w, PEOPLE, (next) => next.revision > game.revision);
}

async function stopPlaying(w: HarnessWorld): Promise<void> {
  w.memo.set(LEFT, await personWithTurn(w, await matchedGameOf(w)));
}

async function letTurnRunOut(w: HarnessWorld): Promise<MultiplayerGame> {
  await w.s.apply(passMultiplayerTime, 31 * SECOND_MS);
  return groupBoards(w, PEOPLE, (game) => standInSides(game).length > 0);
}

async function standInPlays(w: HarnessWorld): Promise<MultiplayerGame> {
  const owner = await ownerOf(w, personWhoLeft(w));
  const game = await groupBoards(w, PEOPLE, (next) =>
    computerPlays(next, owner)
  );
  expect(standInSides(game)).toEqual([
    present(multiplayerSideOf(game, owner), 'the side left'),
  ]);
  return game;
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
  await w.s.until(
    async (s) =>
      (await multiplayerView(s, personWhoLeft(w))).search?.standing ===
      'waiting'
  );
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
    expect(computerPlays(game, await ownerOf(w, person))).toBe(false);
});
Then('every player still has their own side', async (w) => {
  const game = await groupBoards(
    w,
    PEOPLE,
    (next) => standInSides(next).length === 0
  );
  expect(game.outcome).toBe('ongoing');
});
Then(
  'the player who left has lost and one of the others or a draw is the result',
  async (w) => {
    const game = await groupBoards(
      w,
      PEOPLE,
      (next) => next.outcome !== 'ongoing'
    );
    const left = present(
      multiplayerSideOf(game, await ownerOf(w, personWhoLeft(w))),
      'the side left'
    );
    expect(game.outcome).not.toBe(left);
    expect(game.outcome).not.toBe('aborted');
    const changes = multiplayerSides(game).map((side) => ({
      side,
      change: present(game[`${side}_rating_diff`], 'a rating change'),
    }));
    const lost = present(
      changes.find((entry) => entry.side === left),
      'the change of the player who left'
    );
    expect(lost.change).toBeLessThan(0);
    for (const entry of changes)
      expect(entry.change).toBeGreaterThanOrEqual(lost.change);
  }
);
