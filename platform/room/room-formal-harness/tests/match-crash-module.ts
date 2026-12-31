import { asKeyword } from '@platform/keyword-shared/keyword';
import {
  createMessageNamespace,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import {
  CancelScheduleEffect,
  ROOM_SCHEDULER_IDENTITY,
  ScheduleEffect,
} from '@platform/room-shared/builtin';
import { defineRoom } from '@platform/room-shared/module';
import { ROOM_ERROR_TYPE, type RoomState } from '@platform/room-shared/types';

export const PLAYERS = ['alice', 'bob'] as const;
export type Player = (typeof PLAYERS)[number];
export type CrashOutcome = 'ongoing' | 'white' | 'black' | 'draw';

export const START_MS = 1_800_000_000_000;
const STATE_KEY = asKeyword('match-crash/game');
const DEADLINE_ID = 'match-crash/clock';
const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const WHITE_FEN =
  'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
const BLACK_FEN =
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 3 3';

export type CrashGame = {
  readonly rev: number;
  readonly fen: string;
  readonly pgn: string;
  readonly turn: Player | '';
  readonly outcome: CrashOutcome;
  readonly reason: string | null;
  readonly winner: Player | null;
  readonly timed: boolean;
  readonly whiteMs: number;
  readonly blackMs: number;
  readonly turnAtMs: number;
};

type StartPayload = {
  readonly whiteMs: number;
  readonly blackMs: number;
  readonly timed: boolean;
};

type MovePayload = {
  readonly at: number;
  readonly fen: string;
  readonly pgnDelta: string;
  readonly outcome: CrashOutcome;
  readonly reason: string | null;
  readonly note?: string;
};

type FlagPayload = { readonly loser: Player };

const ns = createMessageNamespace('match-crash');
const isOutcome = (v: unknown): v is CrashOutcome =>
  v === 'ongoing' || v === 'white' || v === 'black' || v === 'draw';
const isPlayer = (v: unknown): v is Player => v === 'alice' || v === 'bob';
const isStart = (v: unknown): v is StartPayload =>
  isPlainRecord(v) &&
  typeof v['whiteMs'] === 'number' &&
  typeof v['blackMs'] === 'number' &&
  typeof v['timed'] === 'boolean';
const isMove = (v: unknown): v is MovePayload =>
  isPlainRecord(v) &&
  typeof v['at'] === 'number' &&
  typeof v['fen'] === 'string' &&
  typeof v['pgnDelta'] === 'string' &&
  isOutcome(v['outcome']) &&
  (v['note'] === undefined || typeof v['note'] === 'string');
const isFlag = (v: unknown): v is FlagPayload =>
  isPlainRecord(v) && isPlayer(v['loser']);
const isEmpty = (v: unknown): v is Record<string, never> => isPlainRecord(v);
const isCrashGame = (v: unknown): v is CrashGame =>
  isPlainRecord(v) &&
  typeof v['rev'] === 'number' &&
  typeof v['fen'] === 'string' &&
  typeof v['pgn'] === 'string' &&
  isOutcome(v['outcome']) &&
  typeof v['timed'] === 'boolean';

export const StartCrashMatch = ns('start', isStart);
export const PlayCrashMove = ns('play', isMove);
export const ResignCrashMatch = ns('resign', isEmpty);
export const DrawCrashMatch = ns('draw', isEmpty);
export const FlagCrashMatch = ns('flag', isFlag);
const MatchStarted = ns('started', isStart);
const MatchMoved = ns('moved', isCrashGame);

const opponent = (p: Player): Player => (p === 'alice' ? 'bob' : 'alice');
const winnerFor = (o: CrashOutcome): Player | null =>
  o === 'white' ? 'alice' : o === 'black' ? 'bob' : null;
const conflict = (reason: string) => ({
  ok: false as const,
  error: { type: ROOM_ERROR_TYPE.conflict, reason },
});

export function readCrashGame(state: RoomState): CrashGame | null {
  const raw = state[STATE_KEY];
  return isCrashGame(raw) ? raw : null;
}

function initialGame(start: StartPayload, ts: number): CrashGame {
  return {
    rev: 0,
    fen: INITIAL_FEN,
    pgn: '',
    turn: 'alice',
    outcome: 'ongoing',
    reason: null,
    winner: null,
    timed: start.timed,
    whiteMs: start.whiteMs,
    blackMs: start.blackMs,
    turnAtMs: ts,
  };
}

function deadlineFor(game: CrashGame, turn: Player, nowMs: number) {
  const left = turn === 'alice' ? game.whiteMs : game.blackMs;
  return ScheduleEffect({
    id: DEADLINE_ID,
    at: nowMs + left,
    payload: FlagCrashMatch({ loser: turn }),
  });
}

function spentClocks(game: CrashGame, nowMs: number) {
  const spent = game.timed ? Math.max(0, nowMs - game.turnAtMs) : 0;
  return {
    whiteMs:
      game.turn === 'alice' ? Math.max(0, game.whiteMs - spent) : game.whiteMs,
    blackMs:
      game.turn === 'bob' ? Math.max(0, game.blackMs - spent) : game.blackMs,
    turnAtMs: nowMs,
  };
}

function finishGame(
  game: CrashGame,
  outcome: CrashOutcome,
  reason: string,
  nowMs: number
) {
  const next: CrashGame = {
    ...game,
    ...spentClocks(game, nowMs),
    rev: game.rev + 1,
    turn: '',
    outcome,
    reason,
    winner: winnerFor(outcome),
  };
  const effects = game.timed ? [CancelScheduleEffect({ id: DEADLINE_ID })] : [];
  return { ok: true as const, events: [MatchMoved(next)], effects };
}

function moveEffects(
  next: CrashGame,
  nextTurn: Player,
  nowMs: number
): Message[] {
  if (!next.timed) return [];
  const cancel = CancelScheduleEffect({ id: DEADLINE_ID });
  return next.outcome === 'ongoing'
    ? [cancel, deadlineFor(next, nextTurn, nowMs)]
    : [cancel];
}

function applyPlay(
  game: CrashGame,
  payload: MovePayload,
  who: string,
  nowMs: number
) {
  if (game.outcome !== 'ongoing') return conflict('match already settled');
  if (!isPlayer(who) || who !== game.turn || payload.at !== game.rev)
    return conflict('not active turn or stale revision');
  const nextTurn = opponent(who);
  const delta =
    payload.note === undefined
      ? payload.pgnDelta
      : `${payload.pgnDelta} {${payload.note}}`;
  const pgn = game.pgn.length === 0 ? delta : `${game.pgn} ${delta}`;
  const next: CrashGame = {
    ...game,
    ...spentClocks(game, nowMs),
    rev: game.rev + 1,
    fen: payload.fen,
    pgn,
    turn: payload.outcome === 'ongoing' ? nextTurn : '',
    outcome: payload.outcome,
    reason: payload.reason,
    winner: winnerFor(payload.outcome),
  };
  return {
    ok: true as const,
    events: [MatchMoved(next)],
    effects: moveEffects(next, nextTurn, nowMs),
  };
}

function applyTerminal(
  game: CrashGame,
  command: { readonly payload: Message; readonly ts: number },
  identity: string
) {
  const { payload, ts } = command;
  if (game.outcome !== 'ongoing') return conflict('already settled');
  if (ResignCrashMatch.is(payload) && isPlayer(identity))
    return finishGame(
      game,
      identity === 'alice' ? 'black' : 'white',
      'resignation',
      ts
    );
  if (DrawCrashMatch.is(payload))
    return finishGame(game, 'draw', 'agreement', ts);
  if (FlagCrashMatch.is(payload) && identity === ROOM_SCHEDULER_IDENTITY)
    return finishGame(
      game,
      payload.payload.loser === 'alice' ? 'black' : 'white',
      'timeout',
      ts
    );
  return conflict('unsupported command');
}

function decideCrash(
  state: RoomState,
  command: { readonly payload: Message; readonly ts: number },
  identity: string
) {
  const { payload, ts } = command;
  const game = readCrashGame(state);
  if (StartCrashMatch.is(payload) && game === null) {
    const start = payload.payload;
    const effects = start.timed
      ? [deadlineFor(initialGame(start, ts), 'alice', ts)]
      : [];
    return { ok: true as const, events: [MatchStarted(start)], effects };
  }
  if (game === null) return conflict('match not started');
  if (PlayCrashMove.is(payload))
    return applyPlay(game, payload.payload, identity, ts);
  return applyTerminal(game, command, identity);
}

function reduceCrash(state: RoomState, event: Message): RoomState {
  if (MatchStarted.is(event))
    return { ...state, [STATE_KEY]: initialGame(event.payload, START_MS) };
  return MatchMoved.is(event)
    ? { ...state, [STATE_KEY]: event.payload }
    : state;
}

export const crashMatchModule = defineRoom<RoomState, Message, Message, string>(
  {
    name: 'match-crash',
    initial: () => ({}),
    groupedSaves: {
      mayWait: (e) => MatchMoved.is(e) && e.payload.outcome === 'ongoing',
      keepers: () => [...PLAYERS],
    },
    decide: decideCrash,
    reduce: reduceCrash,
  }
);

function reasonForOutcome(outcome: CrashOutcome): string | null {
  if (outcome === 'white' || outcome === 'black') return 'checkmate';
  return outcome === 'draw' ? 'agreement' : null;
}

export function buildChessMove(
  at: number,
  outcome: CrashOutcome = 'ongoing',
  note?: string
) {
  const fullMove = Math.floor(at / 2) + 1;
  const piece = String((at % 3) + 1);
  const san = at % 2 === 0 ? `${String(fullMove)}. Nf${piece}` : `Nc${piece}`;
  const fen = at % 2 === 0 ? WHITE_FEN : BLACK_FEN;
  return PlayCrashMove({
    at,
    fen,
    pgnDelta: san,
    outcome,
    reason: reasonForOutcome(outcome),
    ...(note === undefined ? {} : { note }),
  });
}
