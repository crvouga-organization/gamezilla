import { present } from '@platform/assert-shared/present';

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
  readonly rooks: Readonly<Record<string, number>>;
};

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

export function castleReady(number: number): string {
  const start = `960:${String(number)}`;
  const row = startRow(number).map((man) => ('KR'.includes(man) ? man : ''));
  const home = fenRow(row);
  return `${home.toLowerCase()}/p1p2p1p/1pnbbnp1/3pp3/3PP3/1PNBBNP1/P1P2P1P/${home} w ${rightsOf(homesOf(start))} - 0 9 ${start}`;
}

export type Men = {
  readonly cells: readonly string[];
  readonly white: boolean;
  readonly rights: string;
  readonly passed: number;
  readonly quiet: number;
  readonly start: string;
  readonly homes: Homes;
};

export type Step = {
  readonly from: number;
  readonly to: number;
  readonly becomes: string;
  readonly castle?: string;
};

type Way = readonly [number, number];

const STRAIGHT: readonly Way[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const SLANTED: readonly Way[] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const JUMPS: readonly Way[] = [
  [1, 2],
  [2, 1],
  [2, -1],
  [1, -2],
  [-1, -2],
  [-2, -1],
  [-2, 1],
  [-1, 2],
];
const SLIDERS: Readonly<Record<string, readonly Way[]>> = {
  r: STRAIGHT,
  b: SLANTED,
  q: [...STRAIGHT, ...SLANTED],
};
const EMPTY = '.';
const PROMOTIONS = ['q', 'r', 'b', 'n'] as const;

export function squareName(square: number): string {
  return `${String.fromCharCode(97 + (square % 8))}${String(Math.floor(square / 8) + 1)}`;
}

function squareOf(name: string): number {
  return name.charCodeAt(0) - 97 + (Number(name.slice(1, 2)) - 1) * 8;
}

function at(cells: readonly string[], square: number): string {
  return present(cells[square], 'a square of the board');
}

function isWhite(man: string): boolean {
  return man !== EMPTY && man === man.toUpperCase();
}

function belongs(man: string, white: boolean): boolean {
  return man !== EMPTY && isWhite(man) === white;
}

function shifted(square: number, [right, up]: Way): number | null {
  const file = (square % 8) + right;
  const rank = Math.floor(square / 8) + up;
  return file < 0 || rank < 0 || file > 7 || rank > 7 ? null : rank * 8 + file;
}

function slide(
  cells: readonly string[],
  from: number,
  way: Way
): readonly number[] {
  const reached: number[] = [];
  for (let distance = 1; distance < 8; distance += 1) {
    const to = shifted(from, [way[0] * distance, way[1] * distance]);
    if (to === null) break;
    reached.push(to);
    if (at(cells, to) !== EMPTY) break;
  }
  return reached;
}

function attackedFrom(
  cells: readonly string[],
  from: number
): readonly number[] {
  const man = at(cells, from);
  const kind = man.toLowerCase();
  const sliding = SLIDERS[kind];
  if (sliding !== undefined)
    return sliding.flatMap((way) => slide(cells, from, way));
  const up = isWhite(man) ? 1 : -1;
  const single: readonly Way[] =
    kind === 'n'
      ? JUMPS
      : kind === 'k'
        ? [...STRAIGHT, ...SLANTED]
        : [
            [1, up],
            [-1, up],
          ];
  return single.map((way) => shifted(from, way)).filter((to) => to !== null);
}

function isAttacked(
  cells: readonly string[],
  square: number,
  byWhite: boolean
): boolean {
  return cells.some(
    (man, from) =>
      belongs(man, byWhite) && attackedFrom(cells, from).includes(square)
  );
}

export function inCheck({ cells, white }: Men): boolean {
  return isAttacked(cells, cells.indexOf(white ? 'K' : 'k'), !white);
}

function pawnSteps(men: Men, from: number): readonly Step[] {
  const { cells, white, passed } = men;
  const up = white ? 1 : -1;
  const next = shifted(from, [0, up]);
  const isVacant = (square: number | null): square is number =>
    square !== null && at(cells, square) === EMPTY;
  const forward = isVacant(next) ? [next] : [];
  const far = shifted(from, [0, 2 * up]);
  const home = Math.floor(from / 8) === (white ? 1 : 6);
  if (home && forward.length > 0 && isVacant(far)) forward.push(far);
  const taking = attackedFrom(cells, from).filter(
    (to) => belongs(at(cells, to), !white) || to === passed
  );
  return [...forward, ...taking].flatMap((to) => {
    const last = Math.floor(to / 8) === (white ? 7 : 0);
    return last
      ? PROMOTIONS.map((becomes) => ({ from, to, becomes }))
      : [{ from, to, becomes: '' }];
  });
}

function between(a: number, b: number): readonly number[] {
  const first = Math.min(a, b);
  return Array.from({ length: Math.abs(a - b) + 1 }, (_, step) => first + step);
}

function castleOf({ cells, white, homes }: Men, right: string) {
  const home = white ? 0 : 56;
  const short = right.toLowerCase() === 'k';
  return {
    king: cells.indexOf(white ? 'K' : 'k'),
    rook: present(homes.rooks[right], 'a castling rook'),
    kingEnd: home + (short ? 6 : 2),
    rookEnd: home + (short ? 5 : 3),
  };
}

function castles(men: Men): readonly Step[] {
  const { cells, white, rights, start } = men;
  return [...rights]
    .filter((right) => isWhite(right) === white)
    .flatMap((castle) => {
      const { king, rook, kingEnd, rookEnd } = castleOf(men, castle);
      const walked = between(king, kingEnd);
      const clear = [...walked, ...between(rook, rookEnd)].every(
        (square) =>
          square === king || square === rook || at(cells, square) === EMPTY
      );
      const safe = walked.every((square) => !isAttacked(cells, square, !white));
      const to = start === '' ? kingEnd : rook;
      return clear && safe ? [{ from: king, to, becomes: '', castle }] : [];
    });
}

function keptRights({ cells, rights, homes }: Men, step: Step): string {
  const man = at(cells, step.from);
  return [...rights]
    .filter((right) => {
      const rook = homes.rooks[right];
      const kingMoved =
        man.toLowerCase() === 'k' && isWhite(man) === isWhite(right);
      return !kingMoved && rook !== step.from && rook !== step.to;
    })
    .join('');
}

function cellsAfter(men: Men, step: Step) {
  const { cells, white, passed } = men;
  const { from, to, becomes, castle } = step;
  const man = at(cells, from);
  const next = [...cells];
  next[from] = EMPTY;
  if (castle !== undefined) {
    const { rook, kingEnd, rookEnd } = castleOf(men, castle);
    next[rook] = EMPTY;
    next[kingEnd] = man;
    next[rookEnd] = at(cells, rook);
    return next;
  }
  next[to] = becomes === '' ? man : white ? becomes.toUpperCase() : becomes;
  if (man.toLowerCase() === 'p' && to === passed)
    next[to - (white ? 8 : -8)] = EMPTY;
  return next;
}

export function captures({ cells, white }: Men, { to }: Step): boolean {
  return belongs(at(cells, to), !white);
}

export function moved(men: Men, step: Step): Men {
  const { cells, white, quiet } = men;
  const { from, to } = step;
  const pawn = at(cells, from).toLowerCase() === 'p';
  return {
    ...men,
    cells: cellsAfter(men, step),
    white: !white,
    rights: keptRights(men, step),
    passed: pawn && Math.abs(to - from) === 16 ? (from + to) / 2 : -1,
    quiet: pawn || captures(men, step) ? 0 : quiet + 1,
  };
}

export function legalSteps(men: Men): readonly Step[] {
  const { cells, white } = men;
  return cells
    .flatMap((man, from) => {
      if (!belongs(man, white)) return [];
      if (man.toLowerCase() === 'p') return pawnSteps(men, from);
      return attackedFrom(cells, from)
        .filter((to) => !belongs(at(cells, to), white))
        .map((to) => ({ from, to, becomes: '' }));
    })
    .concat(castles(men))
    .filter((step) => !inCheck({ ...moved(men, step), white }));
}

export function cannotMate({ cells }: Men): boolean {
  const others = cells
    .map((man, square) => ({
      kind: man.toLowerCase(),
      dark: (Math.floor(square / 8) + (square % 8)) % 2 === 0,
    }))
    .filter(({ kind }) => kind !== EMPTY && kind !== 'k');
  if (others.length <= 1)
    return others.every(({ kind }) => kind === 'b' || kind === 'n');
  return (
    others.every(({ kind }) => kind === 'b') &&
    new Set(others.map(({ dark }) => dark)).size === 1
  );
}

function usualRights(rights: string, start: string, { rooks }: Homes): string {
  if (rights === '-') return '';
  if (start === '') return rights;
  return [...rights]
    .map((file) => {
      const square =
        file.toLowerCase().charCodeAt(0) - 97 + (isWhite(file) ? 0 : 56);
      const named = Object.entries(rooks).find(([, rook]) => rook === square);
      return named?.[0] ?? file;
    })
    .join('');
}

export function rightsText({ start, homes }: Men, rights: string): string {
  if (start === '') return rights;
  return [...rights]
    .map((right) => {
      const file = squareName(
        present(homes.rooks[right], 'a castling rook')
      ).charAt(0);
      return isWhite(right) ? file.toUpperCase() : file;
    })
    .join('');
}

export function menAt(position: string): Men {
  const [rows = '', turn, rights = '-', passed = '-', quiet, , start = ''] =
    position.split(' ');
  const homes = homesOf(start);
  const cells = rows
    .split('/')
    .reverse()
    .flatMap((row) => [
      ...row.replace(/\d/g, (gap) => EMPTY.repeat(Number(gap))),
    ]);
  return {
    cells,
    white: turn === 'w',
    rights: usualRights(rights, start, homes),
    passed: passed === '-' ? -1 : squareOf(passed),
    quiet: Number(quiet),
    start,
    homes,
  };
}

export function written({ from, to, becomes }: Step): string {
  return `${squareName(from)}${squareName(to)}${becomes}`;
}

export function identityOf(men: Men, steps: readonly Step[]): string {
  const { cells, white, rights, passed } = men;
  const capturable = steps.some(
    ({ from, to }) =>
      to === passed && cells[from]?.toLowerCase() === 'p' && from % 8 !== to % 8
  );
  return `${cells.join('')} ${white ? 'w' : 'b'} ${rights} ${capturable ? squareName(passed) : '-'}`;
}
