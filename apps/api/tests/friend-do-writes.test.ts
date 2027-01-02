import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import type { LogEntry } from '@platform/room-shared/types';
import {
  createTurnGames,
  prepareTurnGames,
} from '@platform/turn-game-shared/game-rules';
import { PLAYABLE_GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { SelectGame, ShowGameScreen } from '@product/spaces-shared/games';
import { SpaceDeviceControlAttr } from '@product/spaces-shared/space-device-control';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import {
  ALICE_ID,
  BOB_ID,
  deviceTokenFrom,
  type FriendDoHarness,
  GUEST_GRANTS,
  HOST_GRANTS,
  isPlainRecord,
  joinSeat,
  makeFriendDoHarness,
  type PeerHandle,
} from './friend-do-harness';

type GameRef = {
  readonly gameId: string | null;
  readonly revision: number;
  readonly fen: string;
  readonly turn: 'white' | 'black';
  readonly status: string;
  readonly moveCount: number;
};

function changeChoice(choice: Record<string, unknown>) {
  return {
    type: 'chess-custom-cmd/change',
    payload: choice,
  };
}

function parseGameFields(
  cur: Record<string, unknown>,
  moveCount: number
): GameRef | null {
  const id = cur['id'];
  const revision = cur['revision'];
  const fen = cur['fen'];
  const turn = cur['turn'];
  const status = cur['status'];
  if (
    typeof id !== 'string' ||
    typeof revision !== 'number' ||
    typeof fen !== 'string' ||
    (turn !== 'white' && turn !== 'black') ||
    typeof status !== 'string'
  )
    return null;
  return { gameId: id, revision, fen, turn, status, moveCount };
}

function readChangedRef(payload: unknown): GameRef | null {
  if (!isPlainRecord(payload) || !isPlainRecord(payload['games'])) return null;
  const cur = payload['games']['current'];
  if (!isPlainRecord(cur) || !Array.isArray(cur['moves'])) return null;
  return parseGameFields(cur, cur['moves'].length);
}

function readProgressedRef(payload: unknown): GameRef | null {
  if (!isPlainRecord(payload) || !isPlainRecord(payload['game'])) return null;
  const base = payload['base'];
  const moves = payload['moves'];
  if (typeof base !== 'number' || !Array.isArray(moves)) return null;
  return parseGameFields(payload['game'], base + moves.length);
}

function gameRefFrom(log: readonly LogEntry[]): GameRef {
  let ref: GameRef = {
    gameId: null,
    revision: 0,
    fen: '',
    turn: 'white',
    status: '',
    moveCount: 0,
  };
  for (const { event } of log) {
    const next =
      event.type === 'chess-custom-evt/changed'
        ? readChangedRef(event.payload)
        : event.type === 'chess-custom-evt/progressed'
          ? readProgressedRef(event.payload)
          : null;
    if (next !== null) ref = next;
  }
  return ref;
}

async function loadChessRules() {
  const games = createTurnGames(
    PLAYABLE_GAME_DEFINITIONS.map((g) => g.registration)
  );
  await prepareTurnGames(games);
  return games;
}

async function openSpaceWithAliceAndBob() {
  const h = makeFriendDoHarness();
  await joinSeat(h, ALICE_ID, 'space-membership:alice');
  const alice = await h.connect(ALICE_ID, HOST_GRANTS);
  await joinSeat(h, ALICE_ID, 'space-seat-seen:alice:0');
  const startSpaceRows = h.kv.rowsWritten;
  h.kv.rowsWritten = 0;

  await joinSeat(h, BOB_ID, 'space-membership:bob');
  const bob = await h.connect(BOB_ID, GUEST_GRANTS);
  await joinSeat(h, BOB_ID, 'space-seat-seen:bob:0');
  const joinFriendRows = h.kv.rowsWritten;
  return { h, alice, bob, startSpaceRows, joinFriendRows };
}

async function startFriendChessGame(args: {
  readonly harness: FriendDoHarness;
  readonly alice: PeerHandle;
  readonly bob: PeerHandle;
  readonly aliceToken: string;
  readonly bobToken: string;
  readonly selectFirst: boolean;
}): Promise<void> {
  const { harness: h, alice, bob, aliceToken, bobToken } = args;
  if (args.selectFirst) {
    await h.sendDevice(
      alice,
      aliceToken,
      SelectGame({ game: 'chess', screen: 'vs-human' })
    );
    await h.sendDevice(
      alice,
      aliceToken,
      ShowGameScreen({ screen: 'vs-human' })
    );
  }
  const step = async (
    who: PeerHandle,
    tok: string,
    op: Record<string, unknown>
  ) => {
    const r = gameRefFrom(alice.log);
    await h.sendDevice(
      who,
      tok,
      changeChoice({ gameId: r.gameId, revision: r.revision, ...op })
    );
  };
  await step(alice, aliceToken, {
    operation: 'create',
    game: 'chess',
    mode: 'vs-human',
  });
  await step(alice, aliceToken, {
    operation: 'invite',
    side: 'black',
    person: BOB_ID,
  });
  await step(bob, bobToken, { operation: 'accept', side: 'black' });
  await step(alice, aliceToken, { operation: 'ready' });
  await step(bob, bobToken, { operation: 'ready' });
  await step(alice, aliceToken, { operation: 'start' });
}

async function playUniqueChessPlies(args: {
  readonly harness: FriendDoHarness;
  readonly alice: PeerHandle;
  readonly bob: PeerHandle;
  readonly aliceToken: string;
  readonly bobToken: string;
  readonly plies: number;
  readonly games: ReturnType<typeof createTurnGames>;
}): Promise<void> {
  const seen = new Set<string>();
  for (let ply = 0; ply < args.plies; ply += 1) {
    const ref = gameRefFrom(args.alice.log);
    expect(ref.status).toBe('active');
    const turns = present(
      args.games.turnsForPosition(ref.fen),
      'chess turn rules'
    );
    const legal = turns.legal(ref.fen);
    let chosen = present(legal[0], 'legal chess move');
    for (const uci of legal) {
      const r = turns.play(ref.fen, uci, '', []);
      if (r === null || r.winner !== null) continue;
      const key = r.position.split(' ').slice(0, 4).join(' ');
      if (!seen.has(key)) {
        seen.add(key);
        chosen = uci;
        break;
      }
    }
    const isWhite = ref.turn === 'white';
    args.harness.clock.advance(1_500);
    await args.harness.sendDevice(
      isWhite ? args.alice : args.bob,
      isWhite ? args.aliceToken : args.bobToken,
      changeChoice({
        gameId: ref.gameId,
        revision: ref.revision,
        operation: 'move',
        uci: chosen,
        ply,
      })
    );
  }
}

function readPersistedCurrentGame(state: Record<string, unknown>): {
  readonly status: string;
  readonly moveCount: number;
} {
  const gamesKey = present(
    Object.keys(state).find((k) => k.endsWith('/games')),
    'games attr key'
  );
  const games = state[gamesKey];
  if (!isPlainRecord(games) || !isPlainRecord(games['current']))
    throw new Error('expected current game in room state');
  const cur = games['current'];
  if (typeof cur['status'] !== 'string' || !Array.isArray(cur['moves']))
    throw new Error('expected status and moves on current game');
  return { status: cur['status'], moveCount: cur['moves'].length };
}

test('joinFriend uses 2 DO KV writes and friendGame uses 2 writes (1/person) across 8, 70, and 110 plies', async () => {
  const games = await loadChessRules();
  const { h, alice, bob, startSpaceRows, joinFriendRows } =
    await openSpaceWithAliceAndBob();
  expect(startSpaceRows).toBe(2);
  expect(joinFriendRows).toBe(2);

  const stateAfterJoin = await h.readState();
  expect(SpaceMembersRoomAttr.arrived.from(stateAfterJoin)).toEqual({
    [ALICE_ID]: true,
    [BOB_ID]: true,
  });
  expect(
    SpaceDeviceControlAttr.controls.from(stateAfterJoin)[ALICE_ID]?.clientId
  ).toBe(alice.clientId);
  expect(
    SpaceDeviceControlAttr.controls.from(stateAfterJoin)[BOB_ID]?.clientId
  ).toBe(bob.clientId);

  const aliceToken = deviceTokenFrom(alice.log, ALICE_ID);
  const bobToken = deviceTokenFrom(bob.log, BOB_ID);

  for (const [idx, plies] of [8, 70, 110].entries()) {
    h.kv.rowsWritten = 0;
    await startFriendChessGame({
      harness: h,
      alice,
      bob,
      aliceToken,
      bobToken,
      selectFirst: idx === 0,
    });
    await playUniqueChessPlies({
      harness: h,
      alice,
      bob,
      aliceToken,
      bobToken,
      plies,
      games,
    });
    expect(h.kv.rowsWritten).toBe(1);
    const endRef = gameRefFrom(alice.log);
    await h.sendDevice(
      bob,
      bobToken,
      changeChoice({
        gameId: endRef.gameId,
        revision: endRef.revision,
        operation: 'resign',
      })
    );
    expect(h.kv.rowsWritten).toBe(2);
    expect(gameRefFrom(alice.log).status).toBe('completed');
    expect(gameRefFrom(alice.log).moveCount).toBe(plies);
  }
}, 60_000);

test('mid-game disconnect and DO crash recover all held friend moves without loss', async () => {
  const games = await loadChessRules();
  const { h, alice, bob } = await openSpaceWithAliceAndBob();
  const aliceToken = deviceTokenFrom(alice.log, ALICE_ID);
  const bobToken = deviceTokenFrom(bob.log, BOB_ID);

  h.kv.rowsWritten = 0;
  await startFriendChessGame({
    harness: h,
    alice,
    bob,
    aliceToken,
    bobToken,
    selectFirst: false,
  });
  await playUniqueChessPlies({
    harness: h,
    alice,
    bob,
    aliceToken,
    bobToken,
    plies: 40,
    games,
  });
  expect(h.kv.rowsWritten).toBe(1);
  expect(alice.unsaved?.ids.length).toBeGreaterThanOrEqual(40);

  h.crashRoom();
  const aliceAfter = await h.connect(ALICE_ID, HOST_GRANTS, alice);
  const bobAfter = await h.connect(BOB_ID, GUEST_GRANTS, bob);
  expect(gameRefFrom(aliceAfter.log).moveCount).toBe(40);
  expect(gameRefFrom(bobAfter.log).moveCount).toBe(40);
  expect(gameRefFrom(aliceAfter.log).status).toBe('active');

  const aliceTok2 = deviceTokenFrom(aliceAfter.log, ALICE_ID);
  const nextRef = gameRefFrom(aliceAfter.log);
  const turns = present(games.turnsForPosition(nextRef.fen), 'chess turns');
  const legal = turns.legal(nextRef.fen);
  await h.sendDevice(
    aliceAfter,
    aliceTok2,
    changeChoice({
      gameId: nextRef.gameId,
      revision: nextRef.revision,
      operation: 'move',
      uci: present(legal[0], 'move 41'),
      ply: 40,
    })
  );
  await h.closePeer(bobAfter);
  expect(h.kv.rowsWritten).toBeGreaterThan(1);

  h.crashRoom();
  const persisted = readPersistedCurrentGame(await h.readState());
  expect(persisted.status).toBe('active');
  expect(persisted.moveCount).toBe(41);
}, 60_000);
