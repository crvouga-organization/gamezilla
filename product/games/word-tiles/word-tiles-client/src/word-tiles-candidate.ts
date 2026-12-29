import {
  formatProposal,
  type ProposedTile,
} from '@product/word-tiles-shared/word-tiles-action';
import { parseCell } from '@product/word-tiles-shared/word-tiles-board';
import { parseHand } from '@product/word-tiles-shared/word-tiles-hidden';
import { isOccupied } from '@product/word-tiles-shared/word-tiles-placement';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import {
  BLANK,
  isBlankTile,
  tileOf,
} from '@product/word-tiles-shared/word-tiles-tiles';

type DraftSnapshot = {
  readonly placed: readonly ProposedTile[];
  readonly blankAt: number | null;
};

export type Candidate = DraftSnapshot & {
  readonly base: string;
  readonly order: readonly number[];
  readonly selected: number | null;
  readonly exchange: readonly number[] | null;
  readonly exchangeBase: string | null;
  readonly undo: readonly DraftSnapshot[];
  readonly redo: readonly DraftSnapshot[];
};

export function newCandidate(position: string, hand: string | null): Candidate {
  return {
    base: position,
    order: parseHand(hand ?? '') ?? [],
    placed: [],
    selected: null,
    exchange: null,
    exchangeBase: null,
    blankAt: null,
    undo: [],
    redo: [],
  };
}

function snapshot({ placed, blankAt }: Candidate): DraftSnapshot {
  return { placed, blankAt };
}

function edited(
  candidate: Candidate,
  placed: readonly ProposedTile[]
): Candidate {
  return {
    ...candidate,
    placed,
    undo: [...candidate.undo, snapshot(candidate)],
    redo: [],
  };
}

function rackOf(hand: string | null): readonly number[] {
  return parseHand(hand ?? '') ?? [];
}

function refilledOrder(
  order: readonly number[],
  rack: readonly number[],
  held: ReadonlySet<number>
): number[] {
  const drawn = rack.filter((id) => !order.includes(id));
  const played = order.filter((id) => !held.has(id));
  const refill = (id: number): readonly number[] => {
    const place = played.indexOf(id);
    return place === -1 ? [id] : drawn.slice(place, place + 1);
  };
  return [...order.flatMap(refill), ...drawn.slice(played.length)];
}

function keepsPlacedTile(
  tile: ProposedTile,
  held: ReadonlySet<number>,
  board: string
): boolean {
  return held.has(tile.tile) && board !== '' && !isOccupied(board, tile.cell);
}

function rebasedSelected(
  selected: number | null,
  held: ReadonlySet<number>
): number | null {
  return selected !== null && held.has(selected) ? selected : null;
}

function rebasedExchange(
  candidate: Candidate,
  position: string,
  held: ReadonlySet<number>
): readonly number[] | null {
  const stale = candidate.exchange?.some((id) => !held.has(id)) ?? false;
  return position !== candidate.exchangeBase && stale
    ? null
    : candidate.exchange;
}

export function rebase(
  candidate: Candidate,
  position: string,
  hand: string | null
): Candidate {
  const rack = rackOf(hand);
  const board = decodePosition(position)?.board ?? '';
  const held = new Set(rack);
  const placed = candidate.placed.filter((t) =>
    keepsPlacedTile(t, held, board)
  );
  const same =
    position === candidate.base && placed.length === candidate.placed.length;
  return {
    ...candidate,
    base: position,
    order: refilledOrder(candidate.order, rack, held),
    placed,
    selected: rebasedSelected(candidate.selected, held),
    exchange: rebasedExchange(candidate, position, held),
    blankAt: placed.some((t) => t.cell === candidate.blankAt)
      ? candidate.blankAt
      : null,
    undo: same ? candidate.undo : [],
    redo: same ? candidate.redo : [],
  };
}

export function isPlaced(candidate: Candidate, tile: number): boolean {
  return candidate.placed.some((t) => t.tile === tile);
}

export function pressTile(candidate: Candidate, tile: number): Candidate {
  if (candidate.exchange !== null) {
    const chosen = candidate.exchange.includes(tile)
      ? candidate.exchange.filter((id) => id !== tile)
      : [...candidate.exchange, tile];
    return { ...candidate, exchange: chosen };
  }
  const placed = candidate.placed.find((p) => p.tile === tile);
  if (placed) return pressCell(candidate, placed.cell);
  const selected = candidate.selected;
  if (selected === tile) return { ...candidate, selected: null };
  if (selected === null) return { ...candidate, selected: tile };
  return swapRackTiles(candidate, selected, tile);
}

export function swapRackTiles(
  candidate: Candidate,
  selected: number,
  tile: number
): Candidate {
  if (
    candidate.exchange !== null ||
    candidate.blankAt !== null ||
    selected === tile ||
    !candidate.order.includes(selected) ||
    !candidate.order.includes(tile) ||
    isPlaced(candidate, selected) ||
    isPlaced(candidate, tile)
  )
    return candidate;
  const order = candidate.order.map((id) =>
    id === tile ? selected : id === selected ? tile : id
  );
  return { ...candidate, order, selected: null };
}

export function pressChangesCandidate(
  candidate: Candidate,
  cell: number
): boolean {
  return pressCell(candidate, cell) !== candidate;
}

export function pressCell(candidate: Candidate, cell: number): Candidate {
  const board = decodePosition(candidate.base)?.board ?? '';
  const tentative = candidate.placed.find((t) => t.cell === cell);
  if (tentative !== undefined)
    return {
      ...edited(
        candidate,
        candidate.placed.filter((t) => t !== tentative)
      ),
      blankAt: candidate.blankAt === cell ? null : candidate.blankAt,
    };
  const tile = candidate.selected;
  if (tile === null || board === '' || isOccupied(board, cell))
    return candidate;
  const blank = isBlankTile(tile);
  return {
    ...edited(candidate, [
      ...candidate.placed,
      { cell, tile, assigned: blank ? 'A' : null },
    ]),
    selected: null,
    blankAt: blank ? cell : candidate.blankAt,
  };
}

export function candidateSize(candidate: Candidate): number {
  return Math.sqrt(decodePosition(candidate.base)?.board.length ?? 225);
}
export function dropTile(
  candidate: Candidate,
  tileId: string,
  square: string
): Candidate {
  const tile = Number(tileId);
  const cell = parseCell(square, candidateSize(candidate));
  if (
    cell === null ||
    candidate.blankAt !== null ||
    candidate.exchange !== null ||
    !candidate.order.includes(tile) ||
    candidate.placed.some((p) => p.cell === cell || p.tile === tile)
  )
    return candidate;
  const selected = { ...candidate, selected: tile };
  const placed = pressCell(selected, cell);
  return placed === selected ? candidate : placed;
}

export function assignBlank(candidate: Candidate, letter: string): Candidate {
  const at = candidate.blankAt;
  if (at === null || !/^[A-Z]$/.test(letter)) return candidate;
  return {
    ...edited(
      candidate,
      candidate.placed.map((t) =>
        t.cell === at ? { ...t, assigned: letter } : t
      )
    ),
    blankAt: null,
  };
}

export function placeTileAt(
  candidate: Candidate,
  cell: number,
  tile: number,
  assigned: string | null
): Candidate {
  const board = decodePosition(candidate.base)?.board ?? '';
  if (
    board === '' ||
    isOccupied(board, cell) ||
    candidate.blankAt !== null ||
    candidate.exchange !== null ||
    !candidate.order.includes(tile) ||
    candidate.placed.some((p) => p.cell === cell || p.tile === tile)
  )
    return candidate;
  return {
    ...edited(candidate, [...candidate.placed, { cell, tile, assigned }]),
    selected: null,
  };
}

export function recallAll(candidate: Candidate): Candidate {
  return candidate.placed.length === 0
    ? { ...candidate, selected: null }
    : { ...edited(candidate, []), selected: null, blankAt: null };
}

export function undoEdit(candidate: Candidate): Candidate {
  const previous = candidate.undo.at(-1);
  if (previous === undefined) return candidate;
  return {
    ...candidate,
    ...previous,
    undo: candidate.undo.slice(0, -1),
    redo: [...candidate.redo, snapshot(candidate)],
  };
}

export function redoEdit(candidate: Candidate): Candidate {
  const next = candidate.redo.at(-1);
  if (next === undefined) return candidate;
  return {
    ...candidate,
    ...next,
    redo: candidate.redo.slice(0, -1),
    undo: [...candidate.undo, snapshot(candidate)],
  };
}

export function shuffleRack(
  candidate: Candidate,
  random: () => number
): Candidate {
  const order = [...candidate.order];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const here = order[i];
    const there = order[j];
    if (here === undefined || there === undefined) continue;
    order[i] = there;
    order[j] = here;
  }
  return { ...candidate, order };
}

function alphaRank(id: number): string {
  const symbol = tileOf(id)?.symbol ?? '';
  return symbol === BLANK ? '{' : symbol;
}

function compareAlpha(a: number, b: number): number {
  const rankA = alphaRank(a);
  const rankB = alphaRank(b);
  if (rankA !== rankB) return rankA < rankB ? -1 : 1;
  return a - b;
}

export function sortRackAlpha(candidate: Candidate): Candidate {
  const order = [...candidate.order].sort(compareAlpha);
  return { ...candidate, order };
}

export function sortRackPoints(candidate: Candidate): Candidate {
  const order = [...candidate.order].sort((a, b) => {
    const pointsA = tileOf(a)?.points ?? 0;
    const pointsB = tileOf(b)?.points ?? 0;
    if (pointsB !== pointsA) return pointsB - pointsA;
    return compareAlpha(a, b);
  });
  return { ...candidate, order };
}

export function toggleExchange(candidate: Candidate): Candidate {
  return candidate.exchange === null
    ? { ...recallAll(candidate), exchange: [], exchangeBase: candidate.base }
    : { ...candidate, exchange: null, exchangeBase: null };
}

export function candidateProposal(candidate: Candidate): string | null {
  if (candidate.blankAt !== null) return null;
  if (candidate.exchange !== null)
    return candidate.exchange.length === 0
      ? null
      : formatProposal({ kind: 'exchange', tiles: candidate.exchange });
  if (candidate.placed.length === 0) return null;
  return formatProposal(
    { kind: 'place', tiles: candidate.placed },
    candidateSize(candidate)
  );
}

export function moveDraftTile(
  candidate: Candidate,
  source: string,
  destination: string | null
): Candidate {
  const from = parseCell(source, candidateSize(candidate));
  const tile = candidate.placed.find((p) => p.cell === from);
  if (!tile || candidate.blankAt !== null || candidate.exchange !== null)
    return candidate;
  if (destination === null) return pressCell(candidate, tile.cell);
  const cell = parseCell(destination, candidateSize(candidate));
  const board = decodePosition(candidate.base)?.board;
  if (
    cell === null ||
    !board ||
    isOccupied(board, cell) ||
    candidate.placed.some((p) => p.cell === cell)
  )
    return candidate;
  return {
    ...edited(
      candidate,
      candidate.placed.map((p) => (p === tile ? { ...p, cell } : p))
    ),
    selected: null,
  };
}
