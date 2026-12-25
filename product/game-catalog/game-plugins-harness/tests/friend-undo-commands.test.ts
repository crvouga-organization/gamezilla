import { expect, test } from 'bun:test';
import {
  assertRoomModuleName,
  ROOM_ERROR_TYPE,
} from '@platform/room-shared/types';
import {
  BLUE_FLEET,
  RED_FLEET,
} from '@product/battleship-harness/battleship-fixtures';
import { HARNESS_GAMES } from '@product/game-plugins-harness/harness-games';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { ChangeGameSession } from '@product/game-session-shared/game-session-commands';
import { GameSessionsAttr } from '@product/game-session-shared/game-session-state';
import { TournamentsAttr } from '@product/game-session-shared/space-tournament';
import { SpaceMembersRoomAttr } from '@product/spaces-shared/space-members-messages';
import { createSpaceModule } from '@product/spaces-shared/space-module';
import { present } from './present-value';

const room = createSpaceModule(
  assertRoomModuleName('friend-undo'),
  HARNESS_GAMES.map((item) => item.shared),
  { now: () => 0, random: () => 0, authority: true }
);
const players = { white: 'alice', black: 'bob', red: 'carol', blue: 'dan' };

function initialRoomState(tournament: boolean) {
  let state = {
    ...room.initial(),
    ...SpaceMembersRoomAttr.seats(
      Object.fromEntries(
        [...Object.values(players), 'eve'].map((person) => [
          person,
          { joinedAt: '2026-01-01' },
        ])
      )
    ),
  };
  if (tournament)
    state = {
      ...state,
      ...TournamentsAttr([
        {
          id: 'cup',
          game: 'chess',
          players: ['alice', 'bob'],
          seats: 2,
          first: 0,
          limit: null,
          createdAt: 0,
        },
      ]),
    };
  return state;
}

function friendRoom(tournament: boolean) {
  let state = initialRoomState(tournament);
  let sequence = 0;
  const current = () => present(GameSessionsAttr.from(state).current, 'game');
  function decide(
    actor: string,
    input: GameSessionInput,
    reference: { gameId?: string; revision?: number } = {}
  ) {
    const game = GameSessionsAttr.from(state).current;
    const payload = ChangeGameSession({
      ...input,
      gameId: game?.id ?? null,
      revision: game?.revision ?? 0,
      ...reference,
    });
    const ts = ++sequence;
    return room.decide(state, { id: 'command-' + ts, ts, payload }, actor);
  }
  function play(actor: string, input: GameSessionInput) {
    const result = decide(actor, input);
    if (!result.ok)
      throw new Error(
        actor +
          ' ' +
          input.operation +
          ' failed ' +
          JSON.stringify(result.error)
      );
    state = result.events.reduce(room.reduce, state);
    return current();
  }
  function refuse(
    actor: string,
    input: GameSessionInput,
    reference?: { gameId?: string; revision?: number }
  ) {
    const before = structuredClone(current());
    expect(decide(actor, input, reference)).toMatchObject({
      ok: false,
      error: { type: ROOM_ERROR_TYPE.conflict },
    });
    expect(current()).toEqual(before);
  }
  function move(actor: string, uci: string) {
    return play(actor, { operation: 'move', uci, ply: current().moves.length });
  }
  return { current, play, refuse, move };
}

function chooseBattleshipSetups(
  table: ReturnType<typeof friendRoom>,
  game: string
) {
  if (game !== 'battleship') return;
  const current = table.current();
  for (const side of current.sides) {
    if (current[side].kind !== 'person') continue;
    table.play(players[side], {
      operation: 'setup',
      setup: side === 'white' ? BLUE_FLEET : RED_FLEET,
    });
  }
}

function startTable(
  game: string,
  setting: 'untimed' | 'timed' | 'bot' | 'tournament' | 'local' = 'untimed'
) {
  const table = friendRoom(setting === 'tournament');
  const { play, current } = table;
  play('alice', {
    operation: 'create',
    game,
    mode: setting === 'bot' ? 'vs-bot' : 'vs-human',
  });
  if (setting === 'timed')
    play('alice', { operation: 'clock', minutes: 3, increment: 2 });
  if (setting === 'local') play('alice', { operation: 'local', side: 'black' });
  for (const side of current().sides)
    if (current()[side].kind === 'open')
      play(players[side], { operation: 'claim', side });
  for (const side of current().sides) {
    if (current()[side].kind !== 'person') continue;
    play(players[side], { operation: 'ready' });
  }
  expect(play('alice', { operation: 'start' }).status).toBe('active');
  chooseBattleshipSetups(table, game);
  return table;
}

test('Chess restores just the last move and rejects delayed moves at the restored ply', () => {
  const { play, move, refuse } = startTable('chess');
  refuse('alice', { operation: 'requestUndo', ply: 1 });
  const before = move('alice', 'e2e4');
  const after = move('bob', 'e7e5');
  refuse('alice', { operation: 'requestUndo', ply: 2 });
  refuse('eve', { operation: 'requestUndo', ply: 2 });
  refuse('bob', { operation: 'takeback' });
  const pending = play('bob', { operation: 'requestUndo', ply: 2 });
  expect(pending.undoApprovals).toEqual(['bob']);
  expect(pending.moves).toEqual(after.moves);
  expect(pending.fen).toBe(after.fen);
  refuse('bob', { operation: 'requestUndo', ply: 2 });
  refuse('bob', { operation: 'approveUndo', ply: 2 });
  refuse('bob', { operation: 'declineUndo', ply: 2 });
  refuse('alice', { operation: 'withdrawUndo', ply: 2 });
  refuse('eve', { operation: 'approveUndo', ply: 2 });
  refuse('eve', { operation: 'declineUndo', ply: 2 });
  const restored = play('alice', { operation: 'approveUndo', ply: 2 });
  expect(restored).toMatchObject({
    id: before.id,
    status: 'active',
    fen: before.fen,
    turn: before.turn,
    moves: before.moves,
  });
  expect(restored.revision).toBeGreaterThan(before.revision);
  expect(restored.undoApprovals).toBeUndefined();
  const replacement = { operation: 'move', uci: 'c7c5', ply: 1 } as const;
  refuse('bob', replacement, { revision: before.revision });
  expect(play('bob', replacement).moves.map((m) => m.uci)).toEqual([
    'e2e4',
    'c7c5',
  ]);
});

test('Quoridor Hill needs three distinct opponents to approve the fourth player’s undo', () => {
  const { move, play, refuse, current } = startTable('quoridor-hill');
  move('alice', 'e2');
  move('bob', 'a4');
  const before = move('carol', 'e8');
  const after = move('dan', 'i4');
  refuse('carol', { operation: 'requestUndo', ply: 4 });
  play('dan', { operation: 'requestUndo', ply: 4 });
  play('bob', { operation: 'approveUndo', ply: 4 });
  refuse('bob', { operation: 'approveUndo', ply: 4 });
  refuse('bob', { operation: 'declineUndo', ply: 4 });
  play('alice', { operation: 'approveUndo', ply: 4 });
  expect(current().moves).toEqual(after.moves);
  expect(current().fen).toBe(after.fen);
  expect(play('carol', { operation: 'approveUndo', ply: 4 })).toMatchObject({
    fen: before.fen,
    moves: before.moves,
    turn: 'blue',
  });
  expect(move('dan', 'h5').turn).toBe('white');
});

test('each undo command checks the game, revision and ply independently', () => {
  const { move, play, refuse, current } = startTable('chess');
  const before = move('alice', 'e2e4');
  move('bob', 'e7e5');
  for (const [actor, operation] of [
    ['bob', 'requestUndo'],
    ['alice', 'approveUndo'],
    ['alice', 'declineUndo'],
    ['bob', 'withdrawUndo'],
  ] as const) {
    const input = { operation, ply: 2 };
    const reference = {
      operation,
      gameId: current().id,
      revision: current().revision,
    };
    expect(ChangeGameSession.validatePayload(reference)).toBe(false);
    expect(ChangeGameSession.validatePayload({ ...reference, ply: 0 })).toBe(
      false
    );
    refuse(actor, input, { gameId: 'other-game' });
    refuse(actor, input, { revision: current().revision - 1 });
    refuse(actor, { operation, ply: 1 });
    if (operation === 'requestUndo') play(actor, input);
  }
  expect(play('alice', { operation: 'approveUndo', ply: 2 }).moves).toEqual(
    before.moves
  );
});

test.each([
  { actor: 'bob', operation: 'declineUndo' },
  { actor: 'alice', operation: 'withdrawUndo' },
] as const)(
  '$operation ends the request without changing the position',
  ({ actor, operation }) => {
    const { play, move, refuse } = startTable('chess');
    const after = move('alice', 'e2e4');
    play('alice', { operation: 'requestUndo', ply: 1 });
    expect(play(actor, { operation, ply: 1 })).toMatchObject({
      moves: after.moves,
      fen: after.fen,
      turn: after.turn,
    });
    refuse('bob', { operation: 'approveUndo', ply: 1 });
    expect(move('bob', 'e7e5').moves).toHaveLength(2);
  }
);

test('a move clears a partially approved undo and its votes in Quoridor Hill', () => {
  const { play, move, refuse } = startTable('quoridor-hill');
  move('alice', 'e2');
  play('alice', { operation: 'requestUndo', ply: 1 });
  play('dan', { operation: 'approveUndo', ply: 1 });
  const after = move('bob', 'a4');
  refuse('carol', { operation: 'approveUndo', ply: 2 });
  play('bob', { operation: 'requestUndo', ply: 2 });
  play('alice', { operation: 'approveUndo', ply: 2 });
  expect(play('carol', { operation: 'approveUndo', ply: 2 }).moves).toEqual(
    after.moves
  );
  expect(play('dan', { operation: 'approveUndo', ply: 2 }).moves).toHaveLength(
    1
  );
});

test('a draw offer and an undo request exclude each other in both directions', () => {
  const { play, move, refuse } = startTable('chess');
  move('alice', 'e2e4');
  play('bob', { operation: 'offer' });
  refuse('alice', { operation: 'requestUndo', ply: 1 });
  play('alice', { operation: 'reject' });
  play('alice', { operation: 'requestUndo', ply: 1 });
  refuse('alice', { operation: 'offer' });
  expect(play('bob', { operation: 'approveUndo', ply: 1 }).moves).toEqual([]);
});

test('undoing another player’s move keeps a rejected draw offer on hold until the offerer plays', () => {
  const { play, move, refuse } = startTable('quoridor-hill');
  move('alice', 'e2');
  play('bob', { operation: 'offer' });
  play('carol', { operation: 'reject' });
  refuse('bob', { operation: 'offer' });
  play('alice', { operation: 'requestUndo', ply: 1 });
  for (const actor of ['bob', 'carol', 'dan'])
    play(actor, { operation: 'approveUndo', ply: 1 });
  refuse('bob', { operation: 'offer' });
  move('alice', 'e2');
  refuse('bob', { operation: 'offer' });
  move('bob', 'a4');
  expect(play('bob', { operation: 'offer' }).drawOfferedBy).toBe('bob');
});

test.each(['timed', 'bot', 'tournament', 'local'] as const)(
  '%s Chess refuses an undo request from the last mover',
  (setting) => {
    const { move, refuse } = startTable('chess', setting);
    const after = move('alice', 'e2e4');
    if (setting === 'tournament') expect(after.tournamentId).toBe('cup');
    if (setting === 'timed') expect(after.minutes).toBe(3);
    if (setting === 'bot' || setting === 'local')
      expect(after.black.kind).toBe(setting);
    refuse('alice', { operation: 'requestUndo', ply: 1 });
  }
);

test.each([
  { game: 'word-tiles', action: 'pass' },
  { game: 'battleship', action: 'f2' },
])(
  '$game keeps moves with private information ineligible for undo',
  ({ game, action }) => {
    const { move, refuse } = startTable(game);
    expect(move('alice', action).moves).toHaveLength(1);
    refuse('alice', { operation: 'requestUndo', ply: 1 });
  }
);
