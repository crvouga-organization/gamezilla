import { present } from '@platform/assert-shared/present';

/** Where the knights, rooks and king stand among the five squares bishops and queen leave free. */
const REST = [
  'NNRKR',
  'NRNKR',
  'NRKNR',
  'NRKRN',
  'RNNKR',
  'RNKNR',
  'RNKRN',
  'RKNNR',
  'RKNRN',
  'RKRNN',
] as const;
const STANDARD = 518;
const START = /^960:(\d+)$/;

function setFree(row: string[], nth: number, man: string): void {
  const free = row.flatMap((held, file) => (held === '' ? [file] : []));
  row[present(free[nth], 'a free square')] = man;
}

/** White's back row in a numbered Chess960 start, read from the published numbering table. */
export function startRow(number: number): readonly string[] {
  const row = Array.from({ length: 8 }, () => '');
  row[2 * (number % 4) + 1] = 'B';
  row[2 * (Math.floor(number / 4) % 4)] = 'B';
  setFree(row, Math.floor(number / 16) % 6, 'Q');
  const rest = present(REST[Math.floor(number / 96)], 'a start number');
  for (const man of rest) setFree(row, 0, man);
  return row;
}

export type Homes = {
  readonly king: number;
  /** The rook square behind each castling right. */
  readonly rooks: Readonly<Record<string, number>>;
};

/** The files castling starts from: the numbered start's, or the usual ones without a number. */
export function homesOf(start: string): Homes {
  const number = START.exec(start)?.[1];
  const row = startRow(number === undefined ? STANDARD : Number(number));
  const long = row.indexOf('R');
  const short = row.lastIndexOf('R');
  return {
    king: row.indexOf('K'),
    rooks: { K: short, Q: long, k: 56 + short, q: 56 + long },
  };
}

function fenRow(row: readonly string[]): string {
  return row
    .map((man) => man || '.')
    .join('')
    .replace(/\.+/g, (gap) => String(gap.length));
}

function rightsOf({ rooks }: Homes): string {
  const files = [rooks['K'], rooks['Q']].map((file) =>
    String.fromCharCode(65 + present(file, 'a rook'))
  );
  return `${files.join('')}${files.join('').toLowerCase()}`;
}

/** A middlegame of a numbered start with nothing but kings and rooks left at home. */
export function castleReady(number: number): string {
  const start = `960:${String(number)}`;
  const row = startRow(number).map((man) => ('KR'.includes(man) ? man : ''));
  const home = fenRow(row);
  return `${home.toLowerCase()}/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/${home} w ${rightsOf(homesOf(start))} - 0 9 ${start}`;
}
