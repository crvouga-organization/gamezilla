import { gameClockTime } from '@platform/turn-game-shared/game-record';
import type { GameRecordMetadata } from '@platform/turn-game-shared/game-rules';
import { withoutClockTags } from '@product/chess-rules-shared/move-notation';
import { Chess, type Move } from 'chess.js';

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

function alignedTimes(
  moves: readonly Move[],
  times: NonNullable<GameRecordMetadata['turnTimes']>
): boolean {
  return (
    times.length === moves.length &&
    moves.every((move, index) => {
      const time = times[index];
      return (
        time === null ||
        (time?.side === (move.color === 'w' ? 'white' : 'black') &&
          Number.isSafeInteger(time.remainingMs) &&
          time.remainingMs >= 0 &&
          Number.isSafeInteger(time.spentMs) &&
          time.spentMs >= 0)
      );
    })
  );
}

function recordBoard(board: Chess, times: GameRecordMetadata['turnTimes']) {
  if (!times?.some((time) => time !== null)) return board;
  const moves = board.history({ verbose: true });
  if (!alignedTimes(moves, times)) return board;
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
      const clocks = `[%clk ${gameClockTime(time.remainingMs)}] [%emt ${gameClockTime(time.spentMs)}]`;
      record.setComment(
        [withoutClockTags(comment ?? ''), clocks].filter(Boolean).join(' ')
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

export function chessRecord(
  board: Chess,
  metadata: GameRecordMetadata
): string {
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
  const tags = {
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
  return taggedPgn(recordBoard(board, metadata.turnTimes), tags);
}
