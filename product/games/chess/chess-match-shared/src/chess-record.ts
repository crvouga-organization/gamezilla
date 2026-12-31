import {
  type GameRecordMetadata,
  gameClockTime,
  type RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import { chess960Fen } from '@product/chess-rules-shared/chess960-position';
import { withoutClockTags } from '@product/chess-rules-shared/moves';
import { Chess, type Move } from 'chess.js';
import { numberedMoves } from './numbered-moves';

const RESULTS = { white: '1-0', black: '0-1', draw: '1/2-1/2' } as const;
const EVENTS = {
  bot: 'Chess vs bot',
  local: 'Local chess',
  space: 'Private chess',
};
const safeTag = (text: string): string =>
  text
    .replaceAll(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replaceAll('"', "'")
    .replaceAll('\\', '/');
const rating = (text: string | null): string =>
  /^\d+/.exec(text ?? '')?.[0] ?? '';
function timeControl(control: GameRecordMetadata['timeControl']): string {
  if (control === null) return '?';
  return control.daysPerMove > 0
    ? `1/${control.daysPerMove * 86_400}`
    : `${control.minutes * 60}+${control.incrementSeconds}`;
}

type TurnTimes = NonNullable<GameRecordMetadata['turnTimes']>;
type TurnTime = NonNullable<TurnTimes[number]>;

function alignedTimes(
  sides: readonly ('white' | 'black')[],
  times: TurnTimes
): boolean {
  return (
    times.length === sides.length &&
    sides.every((side, index) => {
      const time = times[index];
      return (
        time === null ||
        (time?.side === side &&
          Number.isSafeInteger(time.remainingMs) &&
          time.remainingMs >= 0 &&
          Number.isSafeInteger(time.spentMs) &&
          time.spentMs >= 0)
      );
    })
  );
}

function clockTags(time: TurnTime): string {
  return `[%clk ${gameClockTime(time.remainingMs)}] [%emt ${gameClockTime(time.spentMs)}]`;
}

function sideOf(move: Move): 'white' | 'black' {
  return move.color === 'w' ? 'white' : 'black';
}

function recordBoard(board: Chess, times: GameRecordMetadata['turnTimes']) {
  if (!times?.some((time) => time !== null)) return board;
  const moves = board.history({ verbose: true });
  if (!alignedTimes(moves.map(sideOf), times)) return board;
  const comments = new Map(
    board.getComments().map(({ fen, comment }) => [fen, comment])
  );
  const start = moves[0]?.before ?? board.fen();
  const record = new Chess(start);
  for (const [key, value] of Object.entries(board.getHeaders()))
    record.setHeader(key, value);
  const initial = comments.get(start);
  if (initial !== undefined) record.setComment(initial);
  for (const [index, move] of moves.entries()) {
    record.move(move.san);
    const comment = comments.get(move.after);
    const time = times[index];
    if (time) {
      record.setComment(
        [withoutClockTags(comment ?? ''), clockTags(time)]
          .filter(Boolean)
          .join(' ')
      );
    } else if (comment !== undefined) record.setComment(comment);
  }
  return record;
}

function taggedPgn(board: Chess, tags: Record<string, string>): string {
  const headers = board.getHeaders();
  try {
    for (const [key, value] of Object.entries(tags))
      board.setHeader(key, value);
    return board.pgn();
  } finally {
    for (const key of Object.keys(tags)) {
      const previous = headers[key];
      if (previous === undefined) board.removeHeader(key);
      else board.setHeader(key, previous);
    }
  }
}

function recordTags(metadata: GameRecordMetadata) {
  const white = metadata.participants[0];
  const black = metadata.participants[1];
  if (
    metadata.participants.length !== 2 ||
    white === undefined ||
    black === undefined
  )
    throw new Error('A chess record requires exactly two participants');
  if (
    metadata.outcome !== 'white' &&
    metadata.outcome !== 'black' &&
    metadata.outcome !== 'draw'
  )
    throw new Error('A chess record requires a chess side or a draw');
  return {
    Event: metadata.mode ? EVENTS[metadata.mode] : 'Multiplayer chess',
    White: safeTag(white.name),
    Black: safeTag(black.name),
    Result: RESULTS[metadata.outcome],
    TimeControl: timeControl(metadata.timeControl),
    WhiteElo: rating(white.rating),
    BlackElo: rating(black.rating),
    Termination: metadata.reason?.startsWith('timeout')
      ? 'time forfeit'
      : 'normal',
  };
}

export function chessRecord(
  board: Chess,
  metadata: GameRecordMetadata
): string {
  return taggedPgn(
    recordBoard(board, metadata.turnTimes),
    recordTags(metadata)
  );
}

function clockedMoves(
  start: string,
  moves: readonly RecordedMove[],
  times: GameRecordMetadata['turnTimes']
): string[] {
  const first = start.split(' ')[1] === 'b' ? 1 : 0;
  const sides = moves.map((_, ply) =>
    (ply + first) % 2 === 0 ? ('white' as const) : ('black' as const)
  );
  const clocks = times && alignedTimes(sides, times) ? times : [];
  const labels = moves.map((move) => move.label);
  return numberedMoves(
    start,
    labels,
    (ply) => ply > 0 && clocks[ply - 1] != null
  ).map((text, ply) => {
    const time = clocks[ply];
    return time ? `${text} {${clockTags(time)}}` : text;
  });
}

/** A Chess960 game as PGN that other programs open: it names the variant and its start. */
export function chess960Record(
  start: string,
  moves: readonly RecordedMove[],
  metadata: GameRecordMetadata
): string {
  const { Event, White, Black, Result, ...rest } = recordTags(metadata);
  const tags = {
    Event,
    Site: '?',
    Date: '????.??.??',
    Round: '?',
    White,
    Black,
    Result,
    ...rest,
    Variant: 'Chess960',
    SetUp: '1',
    FEN: chess960Fen(start),
  };
  const text = clockedMoves(start, moves, metadata.turnTimes);
  return [
    ...Object.entries(tags).map(([tag, value]) => `[${tag} "${value}"]`),
    '',
    [...text, Result].join(' '),
  ].join('\n');
}
