import { present } from '@pkgs/assert-root-shared-ts/present';

export type Men = {
  readonly cells: readonly string[];
  readonly white: boolean;
  readonly rights: string;
  readonly passed: number;
  readonly quiet: number;
};

export type Step = {
  readonly from: number;
  readonly to: number;
  readonly becomes: string;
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

export function squareOf(name: string): number {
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
  const captures = attackedFrom(cells, from).filter(
    (to) => belongs(at(cells, to), !white) || to === passed
  );
  return [...forward, ...captures].flatMap((to) => {
    const last = Math.floor(to / 8) === (white ? 7 : 0);
    return last
      ? PROMOTIONS.map((becomes) => ({ from, to, becomes }))
      : [{ from, to, becomes: '' }];
  });
}

function castles(men: Men): readonly Step[] {
  const { cells, white, rights } = men;
  const home = white ? 0 : 56;
  const king = home + 4;
  const clear = (squares: readonly number[]): boolean =>
    squares.every((square) => at(cells, home + square) === EMPTY);
  const safe = (squares: readonly number[]): boolean =>
    squares.every((square) => !isAttacked(cells, home + square, !white));
  const [short, long] = white ? ['K', 'Q'] : ['k', 'q'];
  return [
    ...(rights.includes(String(short)) && clear([5, 6]) && safe([4, 5, 6])
      ? [{ from: king, to: home + 6, becomes: '' }]
      : []),
    ...(rights.includes(String(long)) && clear([1, 2, 3]) && safe([2, 3, 4])
      ? [{ from: king, to: home + 2, becomes: '' }]
      : []),
  ];
}

function keptRights(rights: string, step: Step): string {
  const corners: Readonly<Record<number, string>> = {
    0: 'Q',
    7: 'K',
    4: 'KQ',
    56: 'q',
    63: 'k',
    60: 'kq',
  };
  const lost = `${corners[step.from] ?? ''}${corners[step.to] ?? ''}`;
  return [...rights].filter((right) => !lost.includes(right)).join('');
}

function cellsAfter({ cells, white, passed }: Men, step: Step) {
  const { from, to, becomes } = step;
  const man = at(cells, from);
  const kind = man.toLowerCase();
  const next = [...cells];
  next[from] = EMPTY;
  next[to] = becomes === '' ? man : white ? becomes.toUpperCase() : becomes;
  if (kind === 'p' && to === passed) next[to - (white ? 8 : -8)] = EMPTY;
  if (kind === 'k' && Math.abs(to - from) === 2) {
    const corner = to > from ? to + 1 : to - 2;
    next[(from + to) / 2] = at(cells, corner);
    next[corner] = EMPTY;
  }
  return next;
}

export function moved(men: Men, step: Step): Men {
  const { cells, white, rights, quiet } = men;
  const { from, to } = step;
  const pawn = at(cells, from).toLowerCase() === 'p';
  const captured = at(cells, to) !== EMPTY;
  return {
    cells: cellsAfter(men, step),
    white: !white,
    rights: keptRights(rights, step),
    passed: pawn && Math.abs(to - from) === 16 ? (from + to) / 2 : -1,
    quiet: pawn || captured ? 0 : quiet + 1,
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

export function menAt(position: string): Men {
  const [rows = '', turn, rights = '-', passed = '-', quiet] =
    position.split(' ');
  const cells = rows
    .split('/')
    .reverse()
    .flatMap((row) => [
      ...row.replace(/\d/g, (gap) => EMPTY.repeat(Number(gap))),
    ]);
  return {
    cells,
    white: turn === 'w',
    rights: rights === '-' ? '' : rights,
    passed: passed === '-' ? -1 : squareOf(passed),
    quiet: Number(quiet),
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
