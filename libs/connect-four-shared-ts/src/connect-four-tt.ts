const TT_SIZE = 1 << 16;
export const TT_MASK = TT_SIZE - 1;
export const FLAG_EXACT = 1;
export const FLAG_LOWER = 2;
export const FLAG_UPPER = 3;

export type TranspositionTable = {
  readonly keyA: Uint32Array;
  readonly keyB: Uint32Array;
  readonly gen: Uint32Array;
  readonly depth: Uint8Array;
  readonly flag: Uint8Array;
  readonly bestMove: Int8Array;
  readonly score: Int32Array;
  epoch: number;
};

export type ProbeQuery = {
  readonly slot: number;
  readonly keyA: number;
  readonly keyB: number;
  readonly depth: number;
  readonly alpha: number;
  readonly beta: number;
};

export type TableEntry = {
  readonly slot: number;
  readonly keyA: number;
  readonly keyB: number;
  readonly depth: number;
  readonly bestColumn: number;
  readonly bestScore: number;
  readonly origAlpha: number;
  readonly beta: number;
};

export const SHARED_TT: TranspositionTable = {
  keyA: new Uint32Array(TT_SIZE),
  keyB: new Uint32Array(TT_SIZE),
  gen: new Uint32Array(TT_SIZE),
  depth: new Uint8Array(TT_SIZE),
  flag: new Uint8Array(TT_SIZE),
  bestMove: new Int8Array(TT_SIZE),
  score: new Int32Array(TT_SIZE),
  epoch: 1,
};

export function clearTable(table: TranspositionTable): void {
  table.epoch++;
  if (table.epoch < 0x7fffffff) return;
  table.gen.fill(0);
  table.epoch = 1;
}

function isBoundHit(
  flag: number,
  score: number,
  alpha: number,
  beta: number
): boolean {
  if (flag === FLAG_EXACT) return true;
  if (flag === FLAG_LOWER) return score >= beta;
  return flag === FLAG_UPPER && score <= alpha;
}

export function probeTable(
  tt: TranspositionTable,
  query: ProbeQuery
): { readonly hitScore: number | null; readonly ttMove: number } {
  const { slot } = query;
  const matches =
    tt.gen[slot] === tt.epoch &&
    tt.keyA[slot] === query.keyA &&
    tt.keyB[slot] === query.keyB;
  if (!matches) return { hitScore: null, ttMove: -1 };
  const ttMove = tt.bestMove[slot] ?? -1;
  if ((tt.depth[slot] ?? 0) < query.depth) return { hitScore: null, ttMove };
  const storedScore = tt.score[slot] ?? 0;
  const usable = isBoundHit(
    tt.flag[slot] ?? 0,
    storedScore,
    query.alpha,
    query.beta
  );
  return { hitScore: usable ? storedScore : null, ttMove };
}

export function storeTable(tt: TranspositionTable, entry: TableEntry): void {
  if (entry.bestColumn === -1) return;
  tt.gen[entry.slot] = tt.epoch;
  tt.keyA[entry.slot] = entry.keyA;
  tt.keyB[entry.slot] = entry.keyB;
  tt.depth[entry.slot] = entry.depth;
  tt.bestMove[entry.slot] = entry.bestColumn;
  tt.score[entry.slot] = entry.bestScore;
  tt.flag[entry.slot] =
    entry.bestScore <= entry.origAlpha
      ? FLAG_UPPER
      : entry.bestScore >= entry.beta
        ? FLAG_LOWER
        : FLAG_EXACT;
}
