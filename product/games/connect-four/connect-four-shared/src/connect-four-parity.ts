import {
  type ConnectFour,
  type Disc,
  dropDisc,
  landingCell,
  legalColumns,
  winningDrops,
} from './connect-four';
import { bitboardFromGame, bitMoveWins } from './connect-four-bitboard';
import { COLUMNS, ROWS } from './connect-four-config';

type ThreatSquare = {
  readonly column: number;
  readonly row: number;
  readonly cell: number;
  readonly playable: boolean;
  readonly matchesParity: boolean;
};

export type ThreatAnalysis = {
  readonly immediateWins: readonly number[];
  readonly opponentImmediateWins: readonly number[];
  readonly ownThreats: readonly ThreatSquare[];
  readonly opponentThreats: readonly ThreatSquare[];
  readonly ownParityThreats: readonly ThreatSquare[];
  readonly opponentParityThreats: readonly ThreatSquare[];
  readonly stackedOwnColumns: readonly number[];
  readonly stackedOpponentColumns: readonly number[];
  readonly forkColumns: readonly number[];
  readonly supportBlunderColumns: readonly number[];
};

const EMPTY_ANALYSIS: ThreatAnalysis = {
  immediateWins: [],
  opponentImmediateWins: [],
  ownThreats: [],
  opponentThreats: [],
  ownParityThreats: [],
  opponentParityThreats: [],
  stackedOwnColumns: [],
  stackedOpponentColumns: [],
  forkColumns: [],
  supportBlunderColumns: [],
};

export function rowMatchesSideParity(row: number, side: Disc): boolean {
  return side === 1 ? row % 2 === 0 : row % 2 === 1;
}

function collectThreats(
  lo: number,
  hi: number,
  heights: Uint8Array,
  side: Disc
): ThreatSquare[] {
  const threats: ThreatSquare[] = [];
  for (let column = 0; column < COLUMNS; column++) {
    const height = heights[column] ?? ROWS;
    for (let row = height; row < ROWS; row++) {
      if (!bitMoveWins(lo, hi, column, row)) continue;
      threats.push({
        column,
        row,
        cell: row * COLUMNS + column,
        playable: row === height,
        matchesParity: rowMatchesSideParity(row, side),
      });
    }
  }
  return threats;
}

function dominantParityThreats(
  own: readonly ThreatSquare[],
  opponent: readonly ThreatSquare[]
): ThreatSquare[] {
  const lowestOppByCol = new Map<number, number>();
  for (const threat of opponent) {
    const existing = lowestOppByCol.get(threat.column);
    if (existing === undefined || threat.row < existing)
      lowestOppByCol.set(threat.column, threat.row);
  }
  return own.filter((threat) => {
    if (!threat.matchesParity || threat.playable) return false;
    const oppRow = lowestOppByCol.get(threat.column);
    return oppRow === undefined || threat.row < oppRow;
  });
}

function hasAdjacentRows(rows: readonly number[]): boolean {
  for (let i = 1; i < rows.length; i++) {
    const prev = rows[i - 1];
    const curr = rows[i];
    if (prev !== undefined && curr !== undefined && curr === prev + 1)
      return true;
  }
  return false;
}

function stackedColumns(threats: readonly ThreatSquare[]): number[] {
  const rowsByCol = new Map<number, number[]>();
  for (const threat of threats) {
    const rows = rowsByCol.get(threat.column) ?? [];
    rows.push(threat.row);
    rowsByCol.set(threat.column, rows);
  }
  const stacked: number[] = [];
  for (const [column, rows] of rowsByCol) {
    if (hasAdjacentRows(rows)) stacked.push(column);
  }
  return stacked.sort((a, b) => a - b);
}

function classifyColumnMoves(game: ConnectFour): {
  readonly forkColumns: readonly number[];
  readonly supportBlunderColumns: readonly number[];
} {
  const forkColumns: number[] = [];
  const supportBlunderColumns: number[] = [];
  for (const column of legalColumns(game)) {
    if (landingCell(game, column) === null) continue;
    const next = dropDisc(game, column);
    if (!next || next.result !== 0) continue;
    if (winningDrops(next).length > 0) supportBlunderColumns.push(column);
    else if (winningDrops(next, game.turn).length >= 2)
      forkColumns.push(column);
  }
  return { forkColumns, supportBlunderColumns };
}

export function analyzeThreats(game: ConnectFour): ThreatAnalysis {
  if (game.result !== 0) return EMPTY_ANALYSIS;
  const state = bitboardFromGame(game);
  const opponent: Disc = game.turn === 1 ? 2 : 1;
  const ownThreats = collectThreats(
    state.curLo,
    state.curHi,
    state.heights,
    game.turn
  );
  const opponentThreats = collectThreats(
    state.oppLo,
    state.oppHi,
    state.heights,
    opponent
  );
  const { forkColumns, supportBlunderColumns } = classifyColumnMoves(game);
  return {
    immediateWins: ownThreats.filter((t) => t.playable).map((t) => t.column),
    opponentImmediateWins: opponentThreats
      .filter((t) => t.playable)
      .map((t) => t.column),
    ownThreats,
    opponentThreats,
    ownParityThreats: dominantParityThreats(ownThreats, opponentThreats),
    opponentParityThreats: dominantParityThreats(opponentThreats, ownThreats),
    stackedOwnColumns: stackedColumns(ownThreats),
    stackedOpponentColumns: stackedColumns(opponentThreats),
    forkColumns,
    supportBlunderColumns,
  };
}
