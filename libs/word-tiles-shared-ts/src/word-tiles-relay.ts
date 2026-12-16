import { present } from '@pkgs/assert-root-shared-ts/present';
import type {
  PuzzleChange,
  PuzzleIssue,
} from '@pkgs/turn-game-shared-ts/puzzle-content';
import type { PlacedLetter } from './word-tiles-action';
import { cellName, parseCell } from './word-tiles-board';
import { loadedLexicon } from './word-tiles-lexicon';
import { type GeneratedMove, generateMoves } from './word-tiles-moves';
import {
  evaluatePlacement,
  type PlacementScore,
  unknownWords,
} from './word-tiles-placement';
import type { WordTilesPuzzle } from './word-tiles-puzzle';
import { BLANK, TILES } from './word-tiles-tiles';
import type { WordTrie } from './word-tiles-trie';

type Decoded<T> =
  | { readonly valid: true; readonly value: T }
  | { readonly valid: false; readonly issues: readonly PuzzleIssue[] };

function issue(code: string, message: string): Decoded<never> {
  return { valid: false, issues: [{ code, message }] };
}

type RelayMove = {
  readonly board: string;
  readonly score: PlacementScore;
  readonly placed: readonly PlacedLetter[];
};

type RackPlacement = {
  readonly index: number;
  readonly placed: PlacedLetter;
};

function rackPlacement(
  puzzle: Pick<WordTilesPuzzle, 'rack'>,
  entry: string
): RackPlacement | null {
  const match = /^([a-o](?:[1-9]|1[0-5]))=([0-6])([A-Z]?)$/.exec(entry);
  if (match === null) return null;
  const cell = parseCell(present(match[1], 'match[1]'));
  const index = Number(match[2]);
  const tile = puzzle.rack[index];
  if (cell === null || tile === undefined) return null;
  const isBlank = tile === BLANK;
  if (isBlank !== (match[3] !== '')) return null;
  return {
    index,
    placed: {
      cell,
      letter: isBlank ? present(match[3], 'match[3]') : tile,
      blank: isBlank,
    },
  };
}

export function placementOf(
  puzzle: Pick<WordTilesPuzzle, 'rack'>,
  action: string
): readonly PlacedLetter[] | null {
  if (!action.startsWith('play:')) return null;
  const placements: RackPlacement[] = [];
  for (const entry of action.slice(5).split('.')) {
    const placement = rackPlacement(puzzle, entry);
    if (
      placement === null ||
      placements.some((p) => p.index === placement.index)
    )
      return null;
    placements.push(placement);
  }
  const placed = placements.map((p) => p.placed);
  return new Set(placed.map((p) => p.cell)).size === placed.length
    ? placed
    : null;
}

function evaluateMove(
  puzzle: WordTilesPuzzle,
  action: string
): Decoded<RelayMove> {
  const placed = placementOf(puzzle, action);
  if (placed === null)
    return issue('action', 'Place tiles from the rack on empty squares.');
  const evaluation = evaluatePlacement(puzzle.board, placed);
  if (!evaluation.ok)
    return issue(
      'placement',
      `That placement is not allowed: ${evaluation.refusal}.`
    );
  const lexicon = loadedLexicon(puzzle.lexicon);
  if (lexicon === null)
    return issue(
      'lexicon-unavailable',
      'The word list is still loading. Try again in a moment.'
    );
  const unknown = unknownWords(evaluation.score, lexicon.has);
  return unknown.length > 0
    ? issue('words', `Not in the word list: ${unknown.join(', ')}.`)
    : {
        valid: true,
        value: { board: evaluation.board, score: evaluation.score, placed },
      };
}

export function scorePlacement(
  puzzle: WordTilesPuzzle,
  action: string
): Decoded<number> {
  const result = evaluateMove(puzzle, action);
  return result.valid
    ? { valid: true, value: result.value.score.total }
    : result;
}

export type Relay = {
  readonly racks: readonly string[];
  readonly moves: readonly RelayMove[];
  readonly board: string;
  readonly total: number;
  readonly finished: boolean;
};

export function relayPlays(state: string): readonly string[] | null {
  try {
    const data: unknown = JSON.parse(state);
    if (
      !data ||
      typeof data !== 'object' ||
      !('v' in data) ||
      data.v !== 2 ||
      !('plays' in data) ||
      !Array.isArray(data.plays)
    )
      return null;
    return data.plays.length <= 3 &&
      data.plays.every(
        (play: unknown): play is string =>
          typeof play === 'string' && play.length <= 54
      )
      ? data.plays
      : null;
  } catch {
    return null;
  }
}

function relayState(plays: readonly string[]): string {
  return JSON.stringify({ v: 2, plays });
}

export const INITIAL_RELAY = relayState([]);

export function replayRelay(
  puzzle: WordTilesPuzzle,
  state: string
): Decoded<Relay> {
  const plays = relayPlays(state);
  if (!plays || !puzzle.nextRacks)
    return issue('state', 'This relay cannot be read. Retry the puzzle.');
  const racks = [puzzle.rack, ...puzzle.nextRacks];
  const moves: RelayMove[] = [];
  let board = puzzle.board;
  let total = 0;
  for (const play of plays) {
    const rack = present(racks[moves.length], 'relay rack');
    const move = evaluateMove({ ...puzzle, board, rack }, play);
    if (!move.valid) return move;
    moves.push(move.value);
    board = move.value.board;
    total += move.value.score.total;
  }
  return {
    valid: true,
    value: {
      racks,
      moves,
      board,
      total,
      finished: moves.length === racks.length,
    },
  };
}

export function playRelay(
  puzzle: WordTilesPuzzle,
  state: string,
  action: string
): PuzzleChange {
  const plays = relayPlays(state);
  if (!plays || !replayRelay(puzzle, state).valid)
    return {
      accepted: false,
      issues: [
        { code: 'state', message: 'Retry this relay to restore the racks.' },
      ],
    };
  if (action === 'rewind' && plays.length > 0)
    return { accepted: true, state: relayState(plays.slice(0, -1)) };
  if (plays.length === 3)
    return {
      accepted: false,
      issues: [
        {
          code: 'finished',
          message: 'All three racks are played. Undo a move to try again.',
        },
      ],
    };
  const next = relayState([...plays, action]);
  const checked = replayRelay(puzzle, next);
  return checked.valid
    ? { accepted: true, state: next }
    : { accepted: false, issues: checked.issues };
}

export function rackTileIds(rack: string): readonly number[] {
  const taken = new Set<number>();
  return [...rack].map((symbol) => {
    const tile = TILES.find((t) => t.symbol === symbol && !taken.has(t.id));
    if (tile === undefined) throw new Error(`no ${symbol} tile for the rack`);
    taken.add(tile.id);
    return tile.id;
  });
}

function topMoves(
  board: string,
  rack: string,
  trie: WordTrie,
  budget: number
): readonly GeneratedMove[] {
  const search = generateMoves({
    board,
    rack: rackTileIds(rack),
    trie,
    budget,
  });
  return [...search.moves].sort((a, b) => b.score - a.score);
}

function applyPlaced(board: string, move: GeneratedMove): string | null {
  const next = evaluatePlacement(board, move.placed);
  return next.ok ? next.board : null;
}

function twoRackBestScore(
  board: string,
  racks: readonly string[],
  trie: WordTrie
): number {
  const firstMoves = topMoves(
    board,
    present(racks[0], 'racks[0]'),
    trie,
    30_000
  ).slice(0, 3);
  const second = racks[1];
  if (second === undefined) return firstMoves[0]?.score ?? 0;
  let best = 0;
  for (const move of firstMoves) {
    const nextBoard = applyPlaced(board, move);
    if (nextBoard === null) continue;
    const reply = topMoves(nextBoard, second, trie, 15_000)[0];
    const total = move.score + (reply?.score ?? 0);
    if (total > best) best = total;
  }
  return best;
}

function isBetterLine(
  total: number,
  needed: number,
  bestTotal: number
): boolean {
  const hits = total >= needed;
  const bestHits = bestTotal >= needed;
  return hits !== bestHits ? hits : total > bestTotal;
}

function relayLookahead(
  board: string,
  racks: readonly string[],
  trie: WordTrie,
  needed: number
): GeneratedMove | null {
  const candidates = topMoves(
    board,
    present(racks[0], 'racks[0]'),
    trie,
    140_000
  );
  if (racks.length <= 1)
    return candidates.find((m) => m.score >= needed) ?? null;
  let chosen = candidates[0] ?? null;
  let bestTotal = -1;
  for (const move of candidates.slice(0, 8)) {
    const nextBoard = applyPlaced(board, move);
    if (nextBoard === null) continue;
    const total =
      move.score + twoRackBestScore(nextBoard, racks.slice(1), trie);
    if (isBetterLine(total, needed, bestTotal)) {
      chosen = move;
      bestTotal = total;
    }
  }
  return chosen;
}

export function relayHint(
  puzzle: WordTilesPuzzle,
  state: string
): string | null {
  const relay = replayRelay(puzzle, state);
  if (!relay.valid || relay.value.finished) return null;
  const lexicon = loadedLexicon(puzzle.lexicon);
  if (lexicon === null) return null;
  const racks = relay.value.racks.slice(relay.value.moves.length);
  const rack = racks[0];
  if (rack === undefined) return null;
  const best = relayLookahead(
    relay.value.board,
    racks,
    lexicon.trie,
    puzzle.target - relay.value.total
  );
  if (best === null) return null;
  const ids = rackTileIds(rack);
  return `play:${best.tiles
    .map((t) => `${cellName(t.cell)}=${ids.indexOf(t.tile)}${t.assigned ?? ''}`)
    .join('.')}`;
}
