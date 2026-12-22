import { afterAll, beforeEach, expect, test } from 'bun:test';
import { playMultiplayerMove } from '@libs/game-matchmaking-shared-ts/game';
import { createMultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-creation';
import { MultiplayerGameRepository } from '@libs/game-matchmaking-shared-ts/game-repository';
import type { MultiplayerGame } from '@libs/game-matchmaking-shared-ts/game-state';
import { standInSides } from '@libs/game-matchmaking-shared-ts/game-state';
import {
  leaveSeat,
  takeSeatBack,
} from '@libs/game-matchmaking-shared-ts/match-stand-in';
import {
  STAND_IN_PLAY_MS,
  TURN_GRACE_MS,
  turnDueMs,
  turnLeftMs,
} from '@libs/game-matchmaking-shared-ts/match-turn-limit';
import { requireFreeToReturn } from '@libs/game-matchmaking-shared-ts/multiplayer-absence-mutations';
import {
  multiplayerDeadlineMs,
  pauseMultiplayerClock,
  resumeMultiplayerClock,
} from '@libs/game-matchmaking-shared-ts/multiplayer-clock';
import {
  readMultiplayerHidden,
  saveMultiplayerHands,
} from '@libs/game-matchmaking-shared-ts/multiplayer-hands';
import { settleDueGame } from '@libs/game-matchmaking-upkeep-shared-ts/settle-due-game';
import { present } from '@pkgs/assert-root-shared-ts/present';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  CARD_TABLES,
  cardGame,
  openCardTable,
  TURN_SECONDS,
  tableAt,
} from './turn-limited-fixture';

const TURN_MS = TURN_SECONDS * 1_000 + TURN_GRACE_MS;
const START_MS = 1_000_000;

let db: Awaited<ReturnType<typeof openCardTable>>;
let ids = 0;
const createId = () =>
  `${String((ids += 1)).padStart(8, '0')}-0000-4000-8000-000000000000`;

beforeEach(async () => {
  await db?.disconnect();
  db = await openCardTable();
  await createMultiplayerGame(
    db,
    {
      id: 'cards-1',
      whiteId: 'alice',
      blackId: 'bob',
      redId: 'carol',
      blueId: 'dave',
      timeControl: 'card-table/play',
      rematchOf: null,
      nowMs: START_MS,
      createId,
    },
    CARD_TABLES
  );
});
afterAll(() => db?.disconnect());

const repository = () => new MultiplayerGameRepository(db);
const saved = async (): Promise<MultiplayerGame> =>
  present(await repository().byId('cards-1'), 'the saved game');
const settle = (nowMs: number) =>
  settleDueGame(db, { gameId: 'cards-1', nowMs, createId }, CARD_TABLES);

async function play(person: string, card: string, nowMs: number) {
  const before = await saved();
  const moved = playMultiplayerMove(
    before,
    {
      actorId: person,
      revision: before.revision,
      uci: card,
      nowMs,
      hidden: await readMultiplayerHidden(db, before.id),
    },
    CARD_TABLES
  );
  await saveMultiplayerHands(db, moved.game, {
    hidden: present(moved.hidden, 'the hands left'),
    rules: CARD_TABLES,
    nowMs,
  });
  return repository().save(before, moved.game, nowMs, {
    server: true,
    publish: { createId },
  });
}

async function available(person: string): Promise<boolean> {
  const rows = await db.query(sql<{ available: boolean | number }>`
    SELECT available FROM matchmaking_owners WHERE id = ${person}`);
  return Boolean(rows[0]?.available);
}

// regression: matched-hearts-held-by-absent-player
test('a turn that runs out goes to a computer player and the game goes on', async () => {
  expect(multiplayerDeadlineMs(await saved())).toBe(START_MS + TURN_MS);
  expect(await settle(START_MS + TURN_MS - 1)).toEqual([]);
  expect(await saved()).toMatchObject({ revision: 0, stand_ins: null });

  expect(await settle(START_MS + TURN_MS)).toHaveLength(4);
  expect(await saved()).toMatchObject({
    revision: 1,
    pgn: '1',
    turn: 'bob',
    outcome: 'ongoing',
    stand_ins: 'white',
  });
});

test('each turn starts its own time, shown without the moment kept for a late card', async () => {
  const game = await play('alice', '2', START_MS + 5_000);
  expect(turnDueMs(game)).toBe(START_MS + 5_000 + TURN_MS);
  const limit = present(
    CARD_TABLES.capability('card-table', 'matchmaking')?.turnLimit,
    'the turn limit'
  );
  const left = (side: 'black' | 'red', after: number) =>
    turnLeftMs(game, side, { limit, nowMs: START_MS + 5_000 + after });
  expect([left('black', 0), left('black', 12_000)]).toEqual([30_000, 18_000]);
  expect([left('black', TURN_MS), left('red', 12_000)]).toEqual([0, 30_000]);
});

test('a card played before the computer took over still counts after the time shown is up', async () => {
  await play('alice', '1', START_MS + TURN_MS + 500);
  expect(await saved()).toMatchObject({ revision: 1, stand_ins: null });
});

test("the computer plays the absent seat's own cards, one at a time and slowly enough to see", async () => {
  await settle(START_MS + TURN_MS);
  let now = START_MS + TURN_MS;
  for (const [person, card] of [
    ['bob', '3'],
    ['carol', '5'],
    ['dave', '7'],
  ] as const)
    await play(person, card, (now += 1_000));
  expect(turnDueMs(await saved())).toBe(now + STAND_IN_PLAY_MS);
  expect(await settle(now + STAND_IN_PLAY_MS - 1)).toEqual([]);
  await settle(now + STAND_IN_PLAY_MS);
  expect(await saved()).toMatchObject({ revision: 5, pgn: '1 3 5 7 2' });
  const hands = await db.query(sql<{ hand: string }>`
    SELECT hand FROM chess_multiplayer_hands WHERE game_id = 'cards-1' ORDER BY side`);
  expect(hands.map((row) => row.hand).sort()).toEqual(['', '4', '6', '8']);
});

test('only the person who left settles as having left, whatever their seat scored', async () => {
  await settle(START_MS + TURN_MS);
  let now = START_MS + TURN_MS;
  for (const [person, card] of [
    ['bob', '3'],
    ['carol', '5'],
    ['dave', '7'],
  ] as const)
    await play(person, card, (now += 1_000));
  await settle((now += STAND_IN_PLAY_MS));
  await play('bob', '4', (now += 1_000));
  await play('carol', '6', (now += 1_000));
  await play('dave', '8', (now += 1_000));
  const game = await saved();
  expect(game).toMatchObject({
    outcome: 'black',
    reason: 'lowest total',
    stand_ins: 'white',
  });
  expect(present(game.white_rating_diff, 'alice')).toBeLessThan(0);
  expect(present(game.black_rating_diff, 'bob')).toBeGreaterThan(0);
  expect(present(game.white_rating_diff, 'alice')).toBeLessThan(
    present(game.red_rating_diff, 'carol')
  );
  expect(game.red_rating_diff).toBe(game.blue_rating_diff ?? null);
});

test('someone whose seat was taken can look for another game while this one goes on', async () => {
  expect(await repository().unfinishedCount('alice')).toBe(1);
  expect(await available('alice')).toBe(false);
  await settle(START_MS + TURN_MS);
  expect(await repository().unfinishedCount('alice')).toBe(0);
  expect((await repository().searchLimits('alice')).unfinished).toBe(0);
  expect(
    (await repository().matchmakingFacts(['alice', 'bob'])).get('alice')
  ).toMatchObject({ unfinished: 0 });
  expect(await available('alice')).toBe(true);
  expect(await available('bob')).toBe(false);
});

test('someone who started another game cannot take their old seat back', async () => {
  await settle(START_MS + TURN_MS);
  const now = START_MS + TURN_MS;
  expect(await requireFreeToReturn(db, 'alice', now)).toBeUndefined();
  await createMultiplayerGame(
    db,
    {
      id: 'cards-2',
      whiteId: 'alice',
      blackId: 'erin',
      redId: 'frank',
      blueId: 'grace',
      timeControl: 'card-table/play',
      rematchOf: null,
      nowMs: now,
      createId,
    },
    CARD_TABLES
  );
  await expect(requireFreeToReturn(db, 'alice', now)).rejects.toThrow(
    'You are already playing another multiplayer game.'
  );
});

test('the end of a game does not free someone who already plays another one', async () => {
  await settle(START_MS + TURN_MS);
  await db.run(
    sql`UPDATE matchmaking_owners SET available = ${false} WHERE id = 'alice'`
  );
  await settle(START_MS + 2 * TURN_MS);
  await settle(START_MS + 3 * TURN_MS);
  expect(await saved()).toMatchObject({ outcome: 'aborted' });
  expect(await available('alice')).toBe(false);
  expect(await available('dave')).toBe(true);
});

test('a person takes their seat back with a whole turn and settles as having played', () => {
  const left = cardGame({
    revision: 4,
    stand_ins: 'white,red',
    turn_due_ms: 500,
    turn_due_revision: 4,
  });
  const back = takeSeatBack(left, 'alice', { nowMs: 400, rules: CARD_TABLES });
  expect(standInSides(back)).toEqual(['red']);
  expect(turnDueMs(back)).toBe(400 + TURN_MS);
  const waiting = takeSeatBack(left, 'carol', {
    nowMs: 400,
    rules: CARD_TABLES,
  });
  expect(standInSides(waiting)).toEqual(['white']);
  expect(turnDueMs(waiting)).toBe(500);
  expect(() =>
    takeSeatBack(left, 'bob', { nowMs: 400, rules: CARD_TABLES })
  ).toThrow('You are already playing your own side.');
});

test('resigning hands the seat over and leaves the others playing', () => {
  const game = cardGame({ revision: 4 });
  const left = leaveSeat(game, 'alice', { nowMs: 100, rules: CARD_TABLES });
  expect(left).toMatchObject({ outcome: 'ongoing', stand_ins: 'white' });
  expect(turnDueMs(left)).toBe(100 + STAND_IN_PLAY_MS);
  expect(() =>
    leaveSeat(left, 'alice', { nowMs: 200, rules: CARD_TABLES })
  ).toThrow('A computer player is already playing your side.');
});

test('the last person in a game under way wins it, and one that never got going has no result', () => {
  const leave = (game: MultiplayerGame) =>
    ['alice', 'bob', 'carol'].reduce(
      (current, person) =>
        leaveSeat(current, person, { nowMs: 0, rules: CARD_TABLES }),
      game
    );
  expect(leave(cardGame({ revision: 4 }))).toMatchObject({
    outcome: 'blue',
    reason: 'everyone else left',
    turn: '',
  });
  expect(leave(cardGame({ revision: 3 }))).toMatchObject({
    outcome: 'aborted',
  });
});

test('people who share the best score draw instead of losing the last card', () => {
  const tied = cardGame({
    revision: 7,
    turn: 'dave',
    fen: tableAt(7, [3, 9, 9, 1]),
  });
  const last = (game: MultiplayerGame) =>
    playMultiplayerMove(
      game,
      {
        actorId: 'dave',
        revision: 7,
        uci: '2',
        nowMs: 0,
        hidden: JSON.stringify([[], [], [], ['2']]),
      },
      CARD_TABLES
    ).game.outcome;
  expect(last(tied)).toBe('draw');
  expect(last({ ...tied, stand_ins: 'white' })).toBe('blue');
});

test('a game from before turn limits starts its time instead of losing a turn', async () => {
  await db.run(sql`UPDATE chess_multiplayer_games
    SET turn_due_ms = ${null}, turn_due_revision = ${null} WHERE id = 'cards-1'`);
  const old = await saved();
  expect(multiplayerDeadlineMs(old)).toBeNull();
  const moved = await play('alice', '1', START_MS + 900_000);
  expect(turnDueMs(moved)).toBe(START_MS + 900_000 + TURN_MS);
});

test('a due time an older server left behind after a card is not a missed turn', async () => {
  await db.run(sql`UPDATE chess_multiplayer_games
    SET revision = ${1}, turn = 'bob' WHERE id = 'cards-1'`);
  expect(multiplayerDeadlineMs(await saved())).toBeNull();
  expect(await settle(START_MS + 10 * TURN_MS)).toEqual([]);
});

test('time stands still while the game is paused', async () => {
  const game = await saved();
  const paused = pauseMultiplayerClock(game, START_MS + 10_000);
  expect(multiplayerDeadlineMs(paused)).toBeNull();
  const resumed = resumeMultiplayerClock(paused, START_MS + 70_000);
  expect(multiplayerDeadlineMs(resumed)).toBe(START_MS + TURN_MS + 60_000);
});
