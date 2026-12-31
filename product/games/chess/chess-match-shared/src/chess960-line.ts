import type {
  GameRules,
  RecordedMove,
} from '@platform/turn-game-shared/game-rules';
import {
  chess960Fen,
  chess960Initial,
  chess960Start,
  withStart,
} from '@product/chess-rules-shared/chess960-position';
import { readChessPosition } from './chess-position';
import { EngineReplay } from './engine-replay';
import { numberedMoves } from './numbered-moves';

function startTags(position: string): string {
  return `[Variant "Chess960"]\n[SetUp "1"]\n[FEN "${chess960Fen(position)}"]\n\n`;
}

function storedGame(start: string, moves: readonly RecordedMove[]): string {
  const labels = numberedMoves(
    start,
    moves.map((move) => move.label)
  );
  return `${startTags(start)}${[...labels, '*'].join(' ')}`;
}

function startNumber(position: string): number {
  const start = chess960Start(position);
  if (start === null) throw new Error('Not a Chess960 position');
  return start;
}

function readHistory(position: string, history: string): EngineReplay {
  const fen = /^\[FEN "([^"]+)"\]$/m.exec(history)?.[1] ?? '';
  const start = withStart(fen, startNumber(position));
  if (readChessPosition(start) === null)
    throw new Error('Invalid Chess960 setup');
  const replay = new EngineReplay(start);
  if (
    !replay.readAll(history.slice(startTags(start).length)) ||
    storedGame(start, replay.moves) !== history
  )
    throw new Error('Unreadable Chess960 game');
  return replay;
}

function replayActions(
  position: string,
  actions: readonly string[]
): EngineReplay {
  const replay = new EngineReplay(chess960Initial(startNumber(position)));
  if (!actions.every((action) => replay.play(action)))
    throw new Error('Illegal Chess960 replay action');
  return replay;
}

type LastLine = { readonly line: EngineReplay; readonly history: string };

/** The game last played on, so its next move does not play it all over again. */
let last: LastLine | null = null;

function heldLine(
  position: string,
  history: string,
  actions: readonly string[]
): EngineReplay | null {
  if (last === null || last.line.position !== position) return null;
  const { moves } = last.line;
  const known = history !== '' ? history === last.history : actions.length > 0;
  if (!known) return null;
  if (actions.length === 0) return last.line;
  return moves.length === actions.length &&
    moves.every((move, index) => move.action === actions[index])
    ? last.line
    : null;
}

/** The whole game that reached this position, refusing any that did not. */
function lineTo(
  position: string,
  history: string,
  actions: readonly string[]
): EngineReplay {
  if (readChessPosition(position) === null)
    throw new Error('Invalid Chess960 position');
  const held = heldLine(position, history, actions);
  if (held !== null) return held;
  if (history === '' && actions.length === 0) return new EngineReplay(position);
  const line =
    history === ''
      ? replayActions(position, actions)
      : readHistory(position, history);
  if (line.position !== position)
    throw new Error('Saved Chess960 line does not match the position');
  if (
    actions.length > 0 &&
    (line.moves.length !== actions.length ||
      line.moves.some((move, index) => move.action !== actions[index]))
  )
    throw new Error('Saved Chess960 line does not match the actions');
  return line;
}

export const playChess960: GameRules['play'] = (
  position,
  action,
  history,
  actions
) => {
  let line: EngineReplay;
  try {
    line = lineTo(position, history, actions);
  } catch {
    return null;
  }
  const start = line.moves[0]?.before ?? position;
  if (!line.play(action)) return null;
  const next = storedGame(start, line.moves);
  last = { line, history: next };
  return {
    position: line.position,
    history: next,
    turn: line.side,
    label: line.moves.at(-1)?.label ?? '',
    ...line.result(),
  };
};

export const chess960Moves: GameRules['moves'] = (
  position,
  history,
  actions
) => [...lineTo(position, history, actions).moves];

export function replayChess960(
  actions: readonly string[],
  ply: number,
  retained: string
): string {
  if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
    throw new Error('Invalid chess replay position');
  return replayActions(retained, actions.slice(0, ply)).position;
}
