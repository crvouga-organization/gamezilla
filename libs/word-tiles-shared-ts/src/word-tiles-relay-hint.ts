import type { WordTilesPuzzle } from './word-tiles-puzzle';
import { relayPlays, relayState, replayRelay } from './word-tiles-relay';

export type RankedPlay = { readonly play: string; readonly score: number };

export type PlayLimits = {
  readonly most: number;
  readonly maxMoves?: number;
};

export type PlaySearch = {
  readonly plays: readonly RankedPlay[];
  readonly found: number;
};

type RackTurn = {
  readonly board: string;
  readonly rack: string;
  readonly needed: number;
  readonly last: boolean;
};

type Line = { readonly plays: readonly string[]; readonly slips: number };

type SearchPlays = (turn: RackTurn, limits: PlayLimits) => PlaySearch;

const BEST_PLAYS: PlayLimits = { most: 4 };
const ANY_PLAY: PlayLimits = { most: 1, maxMoves: 1 };
const MOST_BOARDS = 16;
const MOST_MOVES = 20_000;

function isBetter(line: Line, than: Line): boolean {
  return line.slips === than.slips
    ? line.plays.length > than.plays.length
    : line.slips < than.slips;
}

function takeBest(open: Line[]): Line | undefined {
  let best = 0;
  for (const [at, line] of open.entries()) {
    const leader = open[best];
    if (leader !== undefined && isBetter(line, leader)) best = at;
  }
  return open.splice(best, 1)[0];
}

function longerLines(
  line: Line,
  plays: readonly RankedPlay[]
): readonly Line[] {
  return plays.map(({ play }, slip) => ({
    plays: [...line.plays, play],
    slips: line.slips + slip,
  }));
}

function turnAfter(
  puzzle: WordTilesPuzzle,
  plays: readonly string[]
): RackTurn | null {
  const relay = replayRelay(puzzle, relayState(plays));
  if (!relay.valid) return null;
  const { racks, moves, board, total } = relay.value;
  const rack = racks[moves.length];
  if (rack === undefined) return null;
  return {
    board,
    rack,
    needed: puzzle.target - total,
    last: moves.length === racks.length - 1,
  };
}

function winningLine(
  puzzle: WordTilesPuzzle,
  played: readonly string[],
  search: SearchPlays
): readonly string[] | null {
  const open: Line[] = [{ plays: played, slips: 0 }];
  let moves = 0;
  for (let at = 0; at < MOST_BOARDS && moves < MOST_MOVES; at++) {
    const line = takeBest(open);
    if (line === undefined) return null;
    const turn = turnAfter(puzzle, line.plays);
    if (turn === null) return null;
    const settled = turn.needed <= 0 && line.plays.length > played.length;
    const { plays, found } = search(turn, settled ? ANY_PLAY : BEST_PLAYS);
    moves += found;
    const [best] = plays;
    if (!turn.last) open.push(...longerLines(line, plays));
    else if (best !== undefined && best.score >= turn.needed)
      return [...line.plays, best.play];
  }
  return null;
}

export function relayHint(
  puzzle: WordTilesPuzzle,
  state: string,
  search: SearchPlays
): string | null {
  const played = relayPlays(state);
  if (played === null) return null;
  return winningLine(puzzle, played, search)?.[played.length] ?? null;
}
