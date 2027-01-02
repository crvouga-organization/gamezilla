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
  MatchMoveApplied,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
} from '@product/game-matchmaking-shared/match-room';
import { spendMultiplayerClock } from '@product/game-matchmaking-shared/multiplayer-clock';
import {
  applyCompactMatchMove,
  createMatchRoomModule,
  encodeCompactMatchMove,
  MatchMoveCompact,
} from '../src/simulation-match-input';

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
  'e2e4|e4|rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1|black||',
  'd7d5|d5|rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2|white||',
  'e4e5|e5|rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2|black||',
  'f7f5|f5|rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3|white||',
  'e5f6|exf6|rnbqkbnr/ppp1p1pp/5P2/3p4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 3|black||',
  'b8c6|Nc6|r1bqkbnr/ppp1p1pp/2n2P2/3p4/8/8/PPPP1PPP/RNBQKBNR w KQkq - 1 4|white||',
  'f6g7|fxg7|r1bqkbnr/ppp1p1Pp/2n5/3p4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 4|black||',
  'c8f5|Bf5|r2qkbnr/ppp1p1Pp/2n5/3p1b2/8/8/PPPP1PPP/RNBQKBNR w KQkq - 1 5|white||',
  'g1f3|Nf3|r2qkbnr/ppp1p1Pp/2n5/3p1b2/8/5N2/PPPP1PPP/RNBQKB1R b KQkq - 2 5|black||',
  'd8d7|Qd7|r3kbnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPP1PPP/RNBQKB1R w KQkq - 3 6|white||',
  'f1e2|Be2|r3kbnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPPBPPP/RNBQK2R b KQkq - 4 6|black||',
  'e8c8|O-O-O|2kr1bnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPPBPPP/RNBQK2R w KQ - 5 7|white||',
  'e1g1|O-O|2kr1bnr/pppqp1Pp/2n5/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 b - - 6 7|black||',
  'g8f6|Nf6|2kr1b1r/pppqp1Pp/2n2n2/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 w - - 7 8|white||',
  'g7h8q|gxh8=Q|2kr1b1Q/pppqp2p/2n2n2/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 b - - 0 8|black||',
  'f8h6|Bh6|2kr3Q/pppqp2p/2n2n1b/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 w - - 1 9|white||',
  'h8d8|Qxd8#|2kQ4/pppqp2p/2n2n1b/3p1b2/8/5N2/PPPPBPPP/RNBQ1RK1 b - - 0 9|black|white|checkmate',
].map((row) => {
  const [uci = '', san = '', fen = '', turn = '', winner = '', reason = ''] =
    row.split('|');
  return [
    uci,
    san,
    fen,
    turn === 'white' ? 'white' : 'black',
    winner === 'white' ? 'white' : null,
    reason === '' ? null : reason,
  ];
});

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
  const grouped = present(mod.groupedSaves, 'grouped');
  let legacy = mod.reduce(
    {},
    MultiplayerGameChanged(makeTimedBaseGame(START_FEN, 'tactical-chess/5+2'))
  );
  let compact = legacy;
  let mixed = legacy;
  expect([...grouped.keepers(legacy)].sort()).toEqual(
    [UUID_WHITE, UUID_BLACK].sort()
  );
  for (const [ply, [uci, , , , winner]] of STEPS.entries()) {
    const before = present(matchRoomGame(legacy), 'legacy game');
    const after = stepGame(before, uci, START_MS + (ply + 1) * 1_500, rules);
    const legacyEv = makeLegacyMoveEvent(before, after);
    const packed = encodeCompactMatchMove(before, after, uci, rules);
    if (winner !== null) {
      expect(packed).toBeNull();
      expect(grouped.mayWait(legacyEv)).toBe(false);
      legacy = mod.reduce(legacy, legacyEv);
      compact = mod.reduce(compact, legacyEv);
      mixed = mod.reduce(mixed, legacyEv);
    } else {
      const compactEv = MatchMoveCompact(present(packed, 'compact payload'));
      expect(grouped.mayWait(compactEv)).toBe(true);
      expect(grouped.mayWait(legacyEv)).toBe(true);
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
  expect(applyCompactMatchMove(compact, [2, 'e2e4'], rules)).toBe(compact);
  expect(applyCompactMatchMove({}, [2, 'e2e4'], rules)).toEqual({});
});

test('MatchMoveCompact validates payloads and handles untimed moves', () => {
  expect(
    MatchMoveCompact.is({ type: MatchMoveCompact.type, payload: [2, 'e2e4'] })
  ).toBe(true);
  for (const bad of [
    [1, 'e2e4'],
    [2, ''],
    [2],
    [2, 'e2e4', null, 1, 0],
    [2, 'e2e4', null, 0, 'extra'],
    [2, 'e2e4', [1, 2]],
    [2, 'e2e4', null, 2],
  ]) {
    expect(
      MatchMoveCompact.is({ type: MatchMoveCompact.type, payload: bad })
    ).toBe(false);
  }
  const rules = makeLongUniqueRules();
  const untimed: MatchRoomGame = {
    ...makeTimedBaseGame(
      rules.forControl('long-chess/5+0').initial(),
      'long-chess/5+0'
    ),
    time_control: null,
    white_ms: null,
    black_ms: null,
    clock_at_ms: null,
  };
  const firstAfter = stepGame(untimed, 'g1f3', START_MS + 1_500, rules);
  expect(encodeCompactMatchMove(untimed, firstAfter, 'g1f3', rules)).toEqual([
    2,
    'g1f3',
    null,
    1,
  ]);
  const mod = createMatchRoomModule(rules);
  const afterOne = mod.reduce(
    mod.reduce({}, MultiplayerGameChanged(untimed)),
    MatchMoveCompact([2, 'g1f3', null, 1])
  );
  const beforeTwo = present(matchRoomGame(afterOne), 'after one');
  const secondAfter = stepGame(beforeTwo, 'f3g1', START_MS + 3_000, rules);
  expect(encodeCompactMatchMove(beforeTwo, secondAfter, 'f3g1', rules)).toEqual(
    [2, 'f3g1']
  );
});

test('encodeCompactMatchMove rejects ineligible moves and createMatchRoomModule fails loudly without rules', () => {
  const rules = makeLongUniqueRules();
  const base = makeTimedBaseGame(
    rules.forControl('long-chess/5+0').initial(),
    'long-chess/5+0'
  );
  const after = stepGame(base, 'g1f3', START_MS + 1_500, rules);
  for (const args of [
    [base, { ...after, outcome: 'white' as const, reason: 'checkmate' }],
    [{ ...base, red_id: 'carol' }, after],
    [base, { ...after, red_ms: 1_000 }],
    [base, { ...after, draw_votes: 'white' }],
    [
      { ...base, pgn: '1. d4' },
      { ...after, pgn: '1. e4' },
    ],
    [{ ...base, setup_ready: 'white' }, after],
    [base, { ...after, white_ms: null }],
    [base, { ...after, draw_offer_by: UUID_WHITE }],
    [{ ...base, id: 'other-game' }, after],
    [base, { ...after, reason: 'unexpected' }],
    [base, { ...after, revision: base.revision + 2 }],
  ] as const) {
    expect(encodeCompactMatchMove(args[0], args[1], 'g1f3', rules)).toBeNull();
  }
  expect(encodeCompactMatchMove(base, after, '', rules)).toBeNull();
  const nonDoRules = {
    ...rules,
    forPosition: () => ({
      ...rules.byId('long-chess'),
      setup: { accept: () => null, random: () => '', resolve: () => null },
    }),
  };
  expect(encodeCompactMatchMove(base, after, 'g1f3', nonDoRules)).toBeNull();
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

test('compact ongoing match moves group for both rated and casual matches', () => {
  const mod = createMatchRoomModule(makeScriptedRules());
  const grouped = present(mod.groupedSaves, 'compact match groupedSaves');
  const game = makeTimedBaseGame(START_FEN, 'tactical-chess/5+2');
  const staged = (stakes: string) =>
    mod.reduce({}, MultiplayerGameChanged({ ...game, stakes }));
  const compact = MatchMoveCompact([2, 'e2e4', [299_000, 300_000, 1_000]]);
  for (const stakes of ['rated', 'casual']) {
    const state = staged(stakes);
    expect(grouped.mayGroupIn?.(state)).toBeUndefined();
    expect(grouped.mayWait(compact)).toBe(true);
    expect(grouped.keepers(state)).toHaveLength(2);
  }
});
