import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  createTurnGames,
  type GameRules,
  type PlayedPosition,
} from '@platform/turn-game-shared/game-rules';
import {
  encodePgnDelta,
  multiplayerGameFromRoom,
} from '@product/game-matchmaking-shared/match-intent';
import {
  applyCompactMatchMove,
  createMatchRoomModule,
  encodeCompactMatchMove,
  MatchMoveCompact,
} from '@product/game-matchmaking-shared/match-move-compact';
import {
  MatchMoveApplied,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import { spendMultiplayerClock } from '@product/game-matchmaking-shared/multiplayer-clock';

const START_MS = 1_800_000_000_000;
const UUID_GAME = '550e8400-e29b-41d4-a716-446655440000';
const UUID_WHITE = '6ba7b810-9dad-41d1-80b4-00c04fd430c8';
const UUID_BLACK = '6ba7b811-9dad-41d1-80b4-00c04fd430c8';
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const utf8 = new TextEncoder();

type Step = readonly [
  uci: string,
  san: string,
  fen: string,
  turn: 'white' | 'black',
  winner: 'white' | null,
  reason: string | null,
];

const STEPS: readonly Step[] = [
  [
    'e2e4',
    'e4',
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1',
    'black',
    null,
    null,
  ],
  [
    'd7d5',
    'd5',
    'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2',
    'white',
    null,
    null,
  ],
  [
    'e4e5',
    'e5',
    'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2',
    'black',
    null,
    null,
  ],
  [
    'f7f5',
    'f5',
    'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
    'white',
    null,
    null,
  ],
  [
    'e5f6',
    'exf6',
    'rnbqkbnr/ppp1p1pp/5P2/3p4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3',
    'black',
    null,
    null,
  ],
  [
    'b8c6',
    'Nc6',
    'r1bqkbnr/ppp1p1pp/2n2P2/3p4/8/8/PPPP1PPP/RNBQKBNR w KQkq - 1 4',
    'white',
    null,
    null,
  ],
  [
    'f6g7',
    'fxg7',
    'r1bqkbnr/ppp1p1Pp/2n5/3p4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 4',
    'black',
    null,
    null,
  ],
  [
    'c8f5',
    'Bf5',
    'r2qkbnr/ppp1p1Pp/2n5/3p1b2/8/8/PPPP1PPP/RNBQKBNR w KQkq - 1 5',
    'white',
    null,
    null,
  ],
  [
    'g1f3',
    'Nf3',
    'r2qkbnr/ppp1p1Pp/2n5/3p1b2/8/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 5',
    'black',
    null,
    null,
  ],
  [
    'd8d7',
    'Qd7',
    'r3kbnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPP1PPP/RNBQKB1R w KQkq - 3 6',
    'white',
    null,
    null,
  ],
  [
    'f1e2',
    'Be2',
    'r3kbnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPPBPPP/RNBQK2R b KQkq - 4 6',
    'black',
    null,
    null,
  ],
  [
    'e8c8',
    'O-O-O',
    '2kr1bnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPPBPPP/RNBQK2R w KQ - 5 7',
    'white',
    null,
    null,
  ],
  [
    'e1g1',
    'O-O',
    '2kr1bnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 b - - 6 7',
    'black',
    null,
    null,
  ],
  [
    'g8f6',
    'Nf6',
    '2kr1b1r/pppqp1Pp/2n2n2/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 w - - 7 8',
    'white',
    null,
    null,
  ],
  [
    'g7h8q',
    'gxh8=Q',
    '2kr1b1Q/pppqp2p/2n2n2/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 b - - 0 8',
    'black',
    null,
    null,
  ],
  [
    'f8h6',
    'Bh6',
    '2kr3Q/pppqp2p/2n2n1b/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 w - - 1 9',
    'white',
    null,
    null,
  ],
  [
    'h8d8',
    'Qxd8#',
    '2kQ4/pppqp2p/2n2n1b/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 b - - 0 9',
    'black',
    'white',
    'checkmate',
  ],
];

const appendSan = (history: string, ply: number, san: string): string => {
  const token =
    ply % 2 === 0 ? `${String(Math.floor(ply / 2) + 1)}. ${san}` : san;
  return history === '' ? token : `${history} ${token}`;
};

const wrapRules = (rules: GameRules) =>
  createTurnGames([
    {
      rules,
      capabilities: {
        'vs-human': {},
        matchmaking: {
          namespace: `${rules.id}/`,
          notice: {
            side: (s) => s,
            ending: () => undefined,
            timeoutDraw: () => 'timeout',
          },
        },
        history: { record: () => '' },
      },
    },
  ]);

function makeScriptedRules() {
  const byFen = new Map<
    string,
    { readonly ply: number; readonly step: Step }
  >();
  for (const [ply, step] of STEPS.entries()) {
    byFen.set(ply === 0 ? START_FEN : (STEPS[ply - 1]?.[2] ?? START_FEN), {
      ply,
      step,
    });
  }
  return wrapRules({
    id: 'tactical-chess',
    recognizes: (fen) => fen === START_FEN || STEPS.some((s) => s[2] === fen),
    initial: () => START_FEN,
    play(position, action, history): PlayedPosition | null {
      const hit = byFen.get(position);
      if (hit === undefined || hit.step[0] !== action) return null;
      return {
        position: hit.step[2],
        history: appendSan(history, hit.ply, hit.step[1]),
        turn: hit.step[3],
        label: hit.step[1],
        winner: hit.step[4],
        reason: hit.step[5],
      };
    },
    replay: (_actions, ply) =>
      ply === 0 ? START_FEN : (STEPS[ply - 1]?.[2] ?? START_FEN),
    legal: (position) => {
      const hit = byFen.get(position);
      return hit === undefined ? [] : [hit.step[0]];
    },
    canWin: () => true,
    moves: () => [],
  });
}

function makeLongUniqueRules() {
  const parsePly = (fen: string): number | null => {
    const match = / (\d+)$/.exec(fen);
    if (match === null) return null;
    return (Number(match[1]) - 1) * 2 + (fen.includes(' w ') ? 0 : 1);
  };
  const fenForPly = (ply: number): string =>
    `rnbqkbnr/pppppppp/8/8/4P3/8/PPPP${String(1 + (ply % 4))}PPP/RNBQKBNR ${ply % 2 === 0 ? 'w' : 'b'} KQkq - ${String(ply)} ${String(Math.floor(ply / 2) + 1)}`;
  return wrapRules({
    id: 'long-chess',
    recognizes: (fen) => fen.includes('KQkq - '),
    initial: () => fenForPly(0),
    play(position, action, history): PlayedPosition | null {
      const ply = parsePly(position);
      if (ply === null || action.length < 4) return null;
      return {
        position: fenForPly(ply + 1),
        history: appendSan(history, ply, action),
        turn: ply % 2 === 0 ? 'black' : 'white',
        label: action,
        winner: null,
        reason: null,
      };
    },
    replay: (_actions, ply) => fenForPly(ply),
    legal: (position) => (parsePly(position) === null ? [] : ['g1f3', 'f3g1']),
    canWin: () => true,
    moves: () => [],
  });
}

function makeTimedBaseGame(fen: string, timeControl: string): MatchRoomGame {
  return {
    id: UUID_GAME,
    white_id: UUID_WHITE,
    black_id: UUID_BLACK,
    fen,
    pgn: '',
    revision: 0,
    turn: UUID_WHITE,
    outcome: 'ongoing',
    reason: null,
    paused_at_ms: null,
    time_control: timeControl,
    white_ms: 300_000,
    black_ms: 300_000,
    clock_at_ms: START_MS,
    draw_offer_by: UUID_BLACK,
    draw_revision: 3,
    draw_votes: null,
  };
}

function makeLegacyMoveEvent(before: MatchRoomGame, after: MatchRoomGame) {
  const { pgnDelta, pgnMode } = encodePgnDelta(before.pgn, after.pgn);
  return MatchMoveApplied({
    id: after.id,
    revision: after.revision,
    fen: after.fen,
    pgnDelta,
    ...(pgnMode === undefined ? {} : { pgnMode }),
    turn: after.turn,
    outcome: after.outcome,
    reason: after.reason,
    white_ms: after.white_ms,
    black_ms: after.black_ms,
    clock_at_ms: after.clock_at_ms,
    ...(before.draw_offer_by === after.draw_offer_by
      ? {}
      : { draw_offer_by: after.draw_offer_by }),
  });
}

function stepGame(
  before: MatchRoomGame,
  uci: string,
  nowMs: number,
  rules: ReturnType<typeof makeScriptedRules>
) {
  const spent = spendMultiplayerClock(multiplayerGameFromRoom(before), nowMs);
  const played = present(
    rules.turnsForPosition(before.fen)?.play(before.fen, uci, before.pgn, []),
    `play ${uci}`
  );
  const offerMine = before.draw_offer_by === before.turn;
  const nextTurn = played.turn === 'white' ? before.white_id : before.black_id;
  return {
    ...spent,
    fen: played.position,
    pgn: played.history,
    revision: before.revision + 1,
    turn: played.winner === null ? nextTurn : '',
    outcome: played.winner === null ? ('ongoing' as const) : ('white' as const),
    reason: played.reason,
    draw_offer_by: played.winner === null && offerMine ? before.turn : '',
    draw_votes: null,
  };
}

test('MatchMoveCompact matches MatchMoveApplied across tactics, clocks, turn_times, draw clear, and mixed replay', () => {
  const rules = makeScriptedRules();
  const mod = createMatchRoomModule(rules);
  let legacy = mod.reduce(
    {},
    MultiplayerGameChanged(makeTimedBaseGame(START_FEN, 'tactical-chess/5+2'))
  );
  let compact = legacy;
  let mixed = legacy;
  for (const [ply, [uci, , , , winner]] of STEPS.entries()) {
    const before = present(matchRoomGame(legacy), 'legacy game');
    const after = stepGame(before, uci, START_MS + (ply + 1) * 1_500, rules);
    const legacyEv = makeLegacyMoveEvent(before, after);
    const packed = encodeCompactMatchMove(before, after, uci, rules);
    if (winner !== null) {
      expect(packed).toBeNull();
      expect(present(mod.groupedSaves, 'grouped').mayWait(legacyEv)).toBe(
        false
      );
      legacy = mod.reduce(legacy, legacyEv);
      compact = mod.reduce(compact, legacyEv);
      mixed = mod.reduce(mixed, legacyEv);
    } else {
      const compactEv = MatchMoveCompact(present(packed, 'compact payload'));
      expect(present(mod.groupedSaves, 'grouped').mayWait(compactEv)).toBe(
        true
      );
      legacy = mod.reduce(legacy, legacyEv);
      compact = mod.reduce(compact, compactEv);
      mixed = mod.reduce(mixed, ply % 2 === 0 ? compactEv : legacyEv);
      expect(matchRoomGame(compact)).toEqual(matchRoomGame(legacy));
      expect(matchRoomGame(mixed)).toEqual(matchRoomGame(legacy));
    }
  }
  const done = present(matchRoomGame(compact), 'final game');
  expect([
    done.outcome,
    done.reason,
    done.draw_offer_by,
    done.draw_revision,
  ]).toEqual(['white', 'checkmate', '', 0]);
  expect(done.turn_times?.length).toBeGreaterThan(0);
});

test('encodeCompactMatchMove rejects ineligible moves and createMatchRoomModule fails loudly without rules', () => {
  const rules = makeLongUniqueRules();
  const base = makeTimedBaseGame(
    rules.forControl('long-chess/5+0').initial(),
    'long-chess/5+0'
  );
  const after = stepGame(base, 'g1f3', START_MS + 1_500, rules);
  expect(
    encodeCompactMatchMove(
      base,
      { ...after, outcome: 'white', reason: 'checkmate' },
      'g1f3',
      rules
    )
  ).toBeNull();
  expect(
    encodeCompactMatchMove({ ...base, red_id: 'carol' }, after, 'g1f3')
  ).toBeNull();
  expect(
    encodeCompactMatchMove(base, { ...after, red_ms: 1_000 }, 'g1f3')
  ).toBeNull();
  expect(
    encodeCompactMatchMove(base, { ...after, draw_votes: 'white' }, 'g1f3')
  ).toBeNull();
  expect(
    encodeCompactMatchMove(base, { ...after, pgn: 'replace-history' }, 'g1f3')
  ).toBeNull();
  expect(
    encodeCompactMatchMove(
      { ...base, setup_ready: 'white' },
      after,
      'g1f3',
      rules
    )
  ).toBeNull();
  expect(
    encodeCompactMatchMove(base, { ...after, white_ms: null }, 'g1f3')
  ).toBeNull();
  const noRules = createMatchRoomModule();
  const seeded = noRules.reduce({}, MultiplayerGameChanged(base));
  const payload = present(
    encodeCompactMatchMove(base, after, 'g1f3', rules),
    'compact'
  );
  expect(() => noRules.reduce(seeded, MatchMoveCompact(payload))).toThrow(
    'MatchMoveCompact requires TurnGames rules'
  );
  expect(
    matchRoomGame(applyCompactMatchMove(seeded, payload, rules))?.revision
  ).toBe(1);
});

test('70, 80, and 120 unique-FEN compact moves preserve state and shrink payload', () => {
  const rules = makeLongUniqueRules();
  const mod = createMatchRoomModule(rules);
  const base = makeTimedBaseGame(
    rules.forControl('long-chess/5+0').initial(),
    'long-chess/5+0'
  );
  let state = mod.reduce({}, MultiplayerGameChanged(base));
  let legacyBytes = 0;
  let compactBytes = 0;
  const fens = new Set<string>();
  for (let ply = 0; ply < 120; ply += 1) {
    const before = present(matchRoomGame(state), 'before game');
    const uci = ply % 2 === 0 ? 'g1f3' : 'f3g1';
    const after = stepGame(before, uci, START_MS + (ply + 1) * 1_500, rules);
    fens.add(after.fen);
    const compactEv = MatchMoveCompact(
      present(encodeCompactMatchMove(before, after, uci, rules), 'compact')
    );
    legacyBytes += utf8.encode(
      JSON.stringify(makeLegacyMoveEvent(before, after))
    ).byteLength;
    compactBytes += utf8.encode(JSON.stringify(compactEv)).byteLength;
    state = mod.reduce(state, compactEv);
    if (ply + 1 === 70 || ply + 1 === 80 || ply + 1 === 120) {
      expect(compactBytes).toBeLessThan(Math.floor(legacyBytes * 0.4));
    }
  }
  expect(fens.size).toBe(120);
});
