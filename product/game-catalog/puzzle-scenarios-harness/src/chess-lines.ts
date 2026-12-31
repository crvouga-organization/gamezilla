import { present } from '@platform/assert-shared/present';
import { chosen } from '@product/game-scenarios-harness/draws';
import { drawing } from '@product/puzzle-models-harness/warehouse-boards';
import type { Men, Step } from '@product/turn-game-scenarios-harness/chess-men';
import {
  cannotMate,
  identityOf,
  inCheck,
  legalSteps,
  menAt,
  moved,
  squareName,
  written,
} from '@product/turn-game-scenarios-harness/chess-men';
import { CHESS_REFEREE } from '@product/turn-game-scenarios-harness/chess-referee';
import { numbersBelow } from '@product/turn-game-scenarios-harness/counting';

export type LinePuzzle = {
  readonly id: string;
  readonly position: string;
  readonly line: readonly string[];
};

export type Solving = {
  readonly men: Men;
  readonly line: readonly string[];
  readonly at: number;
  readonly solved: boolean;
};

export type Judged =
  | { readonly kind: 'illegal' }
  | { readonly kind: 'wrong'; readonly action: string }
  | {
      readonly kind: 'correct';
      readonly via: 'line' | 'win' | 'transposition';
      readonly action: string;
      readonly reached: string;
      readonly next: Solving;
    };

const WARM_UP = 14;
const STANDARD_STARTS = (CHESS_REFEREE.starts ?? [])
  .map(menAt)
  .filter(({ start }) => start === '');
const PLAIN: LinePuzzle = {
  id: 'made-plain',
  position: '6k1/8/6K1/R7/8/8/8/8 b - - 0 1',
  line: ['g8h8', 'a5a8'],
};

export function identity(men: Men): string {
  return identityOf(men, legalSteps(men));
}

function stepNamed(men: Men, action: string): Step | null {
  if (cannotMate(men)) return null;
  const text = action.trim().toLowerCase();
  const steps = legalSteps(men);
  const castled = steps.find(({ from, to }) => {
    const king = men.cells[from]?.toLowerCase() === 'k';
    if (!king || Math.abs(to - from) !== 2) return false;
    const corner = to > from ? from + 3 : from - 4;
    return text === `${squareName(from)}${squareName(corner)}`;
  });
  return castled ?? steps.find((step) => written(step) === text) ?? null;
}

function isMate(men: Men): boolean {
  return inCheck(men) && legalSteps(men).length === 0;
}

function playedThrough(men: Men, actions: readonly string[]): Men | null {
  return actions.reduce<Men | null>((position, action) => {
    const step = position === null ? null : stepNamed(position, action);
    return position === null || step === null ? null : moved(position, step);
  }, men);
}

function reordered({ men, line, at }: Solving, step: Step) {
  const [expected, reply, later] = line.slice(at, at + 3);
  if (expected === undefined || reply === undefined || later === undefined)
    return null;
  const planned = stepNamed(men, later);
  if (planned === null || written(planned) !== written(step)) return null;
  const own = playedThrough(men, [expected, reply, later]);
  const other = playedThrough(men, [later, reply, expected]);
  if (own === null || other === null || identity(own) !== identity(other))
    return null;
  return line.map((action, index) =>
    index === at ? later : index === at + 2 ? expected : action
  );
}

function answeredBy(after: Men, line: readonly string[], at: number): Solving {
  const reply = line[at + 1];
  if (reply === undefined)
    return { men: after, line, at: at + 1, solved: true };
  const step = present(stepNamed(after, reply), 'the reply of the line');
  return { men: moved(after, step), line, at: at + 2, solved: false };
}

export function judged(solving: Solving, action: string): Judged {
  const { men, line, at } = solving;
  const step = stepNamed(men, action);
  if (step === null) return { kind: 'illegal' };
  const after = moved(men, step);
  const answer = { action: written(step), reached: identity(after) };
  if (isMate(after))
    return {
      kind: 'correct',
      via: 'win',
      ...answer,
      next: {
        men: after,
        line: [...line.slice(0, at), answer.action],
        at: at + 1,
        solved: true,
      },
    };
  const expected = stepNamed(men, line[at] ?? '');
  if (expected !== null && written(expected) === answer.action)
    return {
      kind: 'correct',
      via: 'line',
      ...answer,
      next: answeredBy(after, line, at),
    };
  const other = reordered(solving, step);
  if (other === null) return { kind: 'wrong', action: answer.action };
  return {
    kind: 'correct',
    via: 'transposition',
    ...answer,
    next: answeredBy(after, other, at),
  };
}

export function startedOn({ position, line }: LinePuzzle): Solving {
  const men = menAt(position);
  const setup = present(
    stepNamed(men, line[0] ?? ''),
    'the first move of the line'
  );
  return { men: moved(men, setup), line, at: 1, solved: false };
}

function positionText({ cells, white, rights, passed, quiet }: Men): string {
  const rows = numbersBelow(8).map((row) =>
    cells
      .slice((7 - row) * 8, (8 - row) * 8)
      .join('')
      .replace(/\.+/g, (gap) => String(gap.length))
  );
  const capture = passed === -1 ? '-' : squareName(passed);
  return `${rows.join('/')} ${white ? 'w' : 'b'} ${rights || '-'} ${capture} ${String(quiet)} 1`;
}

export function madeLine(shape: readonly number[]): LinePuzzle {
  const draw = drawing(shape);
  let men: Men = { ...chosen(STANDARD_STARTS, draw(1_000)), quiet: 0 };
  const warmUp = draw(WARM_UP);
  const wanted = 2 + 2 * draw(3);
  let position = positionText(men);
  const line: string[] = [];
  for (let ply = 0; ply < warmUp + wanted; ply += 1) {
    const steps = legalSteps(men);
    if (steps.length === 0 || cannotMate(men)) break;
    if (ply === warmUp) position = positionText(men);
    const step = present(steps[draw(steps.length)], 'a legal move');
    if (ply >= warmUp) line.push(written(step));
    men = moved(men, step);
  }
  const whole = line.slice(0, line.length - (line.length % 2));
  return whole.length === 0
    ? PLAIN
    : { id: 'made-line', position, line: whole };
}
