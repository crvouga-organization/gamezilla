import { expect, test } from 'bun:test';
import { serialize } from 'node:v8';
import { present } from '@platform/assert-shared/present';
import { encodePgnDelta } from '@product/game-matchmaking-shared/match-intent';
import {
  MatchMoveApplied,
  type MatchMoveAppliedPayload,
  type MatchRoomGame,
  MultiplayerGameChanged,
  matchRoomGame,
  matchRoomModule,
} from '@product/game-matchmaking-shared/match-room';

const MAX_UNSAVED_ENTRIES = 20;
const MAX_HELD_BYTES = 12_000;
const MAX_ATTACHMENT_BYTES = 16_384;
const SERVICE_ID = 'room:service';
const START_MS = 1_800_000_000_000;
const UUID_GAME = '550e8400-e29b-41d4-a716-446655440000';
const UUID_WHITE = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
const UUID_BLACK = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const UUID_CMD = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const utf8 = new TextEncoder();

const SAMPLE_FENS = [
  'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1',
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2',
  'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2',
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 3 3',
  'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
] as const;

type StoredLikeEntry = {
  readonly seq: number;
  readonly ts: number;
  readonly _cid: string;
  readonly event: unknown;
};

type Profile = {
  readonly gameId: string;
  readonly whiteId: string;
  readonly blackId: string;
  readonly cmdId: string;
  readonly timed: boolean;
};

function makeMatchMoveEvent(ply: number, profile: Profile) {
  const fullMove = Math.floor(ply / 2) + 1;
  const isWhite = ply % 2 === 0;
  const beforePgn = '[Event "?"]\n\n1. e4 *';
  const afterPgn = isWhite
    ? `[Event "?"]\n\n1. e4 ${String(fullMove)}. Nf3 *`
    : '[Event "?"]\n\n1. e4 Nf6 *';
  const { pgnDelta, pgnMode } = encodePgnDelta(beforePgn, afterPgn);
  const fen = SAMPLE_FENS[ply % SAMPLE_FENS.length] ?? SAMPLE_FENS[0];
  const clocks = profile.timed
    ? {
        white_ms: 300_000 - ply * 1_500,
        black_ms: 300_000 - ply * 1_200,
        clock_at_ms: START_MS + ply * 1_500,
      }
    : {};
  const payload: MatchMoveAppliedPayload = {
    id: profile.gameId,
    revision: ply + 1,
    fen,
    pgnDelta,
    ...(pgnMode === undefined ? {} : { pgnMode }),
    turn: isWhite ? profile.blackId : profile.whiteId,
    outcome: 'ongoing',
    reason: null,
    ...clocks,
  };
  return MatchMoveApplied(payload);
}

function measureHeld(entries: readonly StoredLikeEntry[], topic: string) {
  const held = { after: 1, entries };
  const json = JSON.stringify(held);
  const attachment = {
    connId: 'conn-alice',
    identityRaw: UUID_WHITE,
    clientId: 'client-alice',
    moduleName: 'chess-match',
    topic,
    traceparent: null,
    grants: [],
    keepsEntries: true,
    held,
  };
  return {
    chars: json.length,
    utf8Bytes: utf8.encode(json).byteLength,
    v8Bytes: serialize(attachment).byteLength,
  };
}

function pliesFitting(entries: readonly StoredLikeEntry[], topic: string) {
  let fitHeld = 0;
  let fitAttachment = 0;
  for (let count = 1; count <= entries.length; count += 1) {
    const m = measureHeld(entries.slice(0, count), topic);
    if (m.utf8Bytes <= MAX_HELD_BYTES) fitHeld = count;
    if (m.v8Bytes <= MAX_ATTACHMENT_BYTES) fitAttachment = count;
  }
  return { fitHeld, fitAttachment };
}

function makeBaseGame(): MatchRoomGame {
  return {
    id: UUID_GAME,
    white_id: UUID_WHITE,
    black_id: UUID_BLACK,
    fen: SAMPLE_FENS[0],
    pgn: '',
    revision: 0,
    turn: UUID_WHITE,
    outcome: 'ongoing',
    reason: null,
    paused_at_ms: null,
  };
}

function buildEntries(profile: Profile, count: number): StoredLikeEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    seq: i + 2,
    ts: START_MS + i * 1_000,
    _cid: profile.cmdId,
    event: makeMatchMoveEvent(i, profile),
  }));
}

function buildCompact(cmdId: string, count: number): StoredLikeEntry[] {
  return Array.from({ length: count }, (_, i) => ({
    seq: i + 2,
    ts: START_MS + i * 1_000,
    _cid: cmdId,
    event: { t: 'm', p: ['e2e4', 1_500] },
  }));
}

test('matchRoomModule groupedSaves holds ongoing moves only', () => {
  const grouped = present(matchRoomModule.groupedSaves, 'match groupedSaves');
  const game = makeBaseGame();
  const ongoing = makeMatchMoveEvent(0, {
    gameId: UUID_GAME,
    whiteId: UUID_WHITE,
    blackId: UUID_BLACK,
    cmdId: UUID_CMD,
    timed: false,
  });
  expect(grouped.mayWait(ongoing)).toBe(true);
  expect(grouped.mayWait(MultiplayerGameChanged(game))).toBe(false);
  for (const outcome of ['white', 'black', 'draw', 'aborted'] as const)
    expect(
      grouped.mayWait(MatchMoveApplied({ ...ongoing.payload, outcome }))
    ).toBe(false);
  const seeded = matchRoomModule.reduce({}, MultiplayerGameChanged(game));
  expect([...grouped.keepers(seeded)].sort()).toEqual(
    [UUID_WHITE, UUID_BLACK].sort()
  );
});

test('matchRoomModule blocks rollbacks after terminal outcomes', () => {
  const base = makeBaseGame();
  for (const [outcome, reason] of [
    ['white', 'checkmate'],
    ['black', 'resignation'],
    ['draw', 'agreement'],
    ['white', 'timeout'],
  ] as const) {
    const settled: MatchRoomGame = {
      ...base,
      revision: 12,
      turn: '',
      outcome,
      reason,
    };
    const state = matchRoomModule.reduce({}, MultiplayerGameChanged(settled));
    const rollback = matchRoomModule.decide(
      state,
      {
        id: 'rollback',
        ts: START_MS,
        payload: MultiplayerGameChanged({ ...base, revision: 13 }),
      },
      SERVICE_ID
    );
    expect(rollback).toEqual({ ok: true, events: [] });
    const afterMove = matchRoomModule.reduce(
      state,
      MatchMoveApplied({
        id: base.id,
        revision: 13,
        fen: SAMPLE_FENS[2],
        pgnDelta: 'e5',
        turn: UUID_BLACK,
        outcome: 'ongoing',
        reason: null,
      })
    );
    expect(matchRoomGame(afterMove)?.outcome).toBe(outcome);
    expect(matchRoomGame(afterMove)?.reason).toBe(reason);
  }
});

test('MatchMoveApplied vs compact payload against 12k and 16k caps', () => {
  const topic = `chess-match:${UUID_GAME}`;
  const shortEntries = buildEntries(
    {
      gameId: 'game-1',
      whiteId: 'alice',
      blackId: 'bob',
      cmdId: 'cmd-0001',
      timed: false,
    },
    70
  );
  const prodEntries = buildEntries(
    {
      gameId: UUID_GAME,
      whiteId: UUID_WHITE,
      blackId: UUID_BLACK,
      cmdId: UUID_CMD,
      timed: true,
    },
    70
  );
  const compactEntries = buildCompact(UUID_CMD, 120);
  const shortFit = pliesFitting(shortEntries, 'chess-match:game-1');
  const prodFit = pliesFitting(prodEntries, topic);
  const compactFit = pliesFitting(compactEntries, topic);
  const prod20 = measureHeld(prodEntries.slice(0, MAX_UNSAVED_ENTRIES), topic);
  const compact20 = measureHeld(
    compactEntries.slice(0, MAX_UNSAVED_ENTRIES),
    topic
  );
  expect(shortFit.fitHeld).toBeGreaterThanOrEqual(MAX_UNSAVED_ENTRIES);
  expect(prodFit.fitHeld).toBeGreaterThanOrEqual(MAX_UNSAVED_ENTRIES);
  expect(prodFit.fitAttachment).toBeGreaterThanOrEqual(MAX_UNSAVED_ENTRIES);
  expect(compactFit.fitHeld).toBeGreaterThan(70);
  expect(compact20.utf8Bytes).toBeLessThan(prod20.utf8Bytes);
  expect(prod20.utf8Bytes).toBeLessThanOrEqual(MAX_HELD_BYTES);
  expect(prod20.v8Bytes).toBeLessThanOrEqual(MAX_ATTACHMENT_BYTES);
  expect(measureHeld(prodEntries, topic).utf8Bytes).toBeGreaterThan(
    MAX_HELD_BYTES
  );
});
