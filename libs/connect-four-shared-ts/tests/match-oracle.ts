import type { ConnectFourConfig } from '@libs/connect-four-shared-ts/connect-four-config';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';

const boards = [
  { board: '7x6', width: 7, height: 6, line: 4 },
  { board: '8x7', width: 8, height: 7, line: 4 },
  { board: '9x7-5', width: 9, height: 7, line: 5 },
] as const;

export const variants = boards.flatMap((spec) =>
  (['classic', 'pop-out'] as const).flatMap((mode) =>
    ([1, 2, 3] as const).map((targetWins) => {
      const config: ConnectFourConfig = { mode, board: spec.board, targetWins };
      const tag = `${mode === 'classic' ? 'c' : 'p'}${spec.width}${targetWins}`;
      const prefix = tag === 'c71' ? '' : tag + ':';
      return { ...spec, config, tag, prefix };
    })
  )
);
type Variant = (typeof variants)[number];
type Side = 1 | 2;
type Masks = Record<Side, bigint>;

function bit(index: number) {
  return 1n << BigInt(index);
}

function grid({ width, height, line }: Variant) {
  const rowPadding = 1;
  const stride = width + rowPadding;
  const cells = Array.from({ length: width * height }, (_, i) =>
    bit(i + Math.floor(i / width))
  );
  const columns = Array.from({ length: width }, (_, x) =>
    Array.from({ length: height }, (_, y) => bit(y * stride + x)).reduce(
      (column, cell) => column | cell,
      0n
    )
  );
  function winning(mask: bigint) {
    let union = 0n;
    for (const step of [1, stride, stride + 1, stride - 1]) {
      let starts = mask;
      for (let i = 1; i < line; i++) starts &= mask >> BigInt(i * step);
      for (let i = 0; i < line; i++) union |= starts << BigInt(i * step);
    }
    return union;
  }
  return { columns, cells, winning, stride: BigInt(stride) };
}
type Grid = ReturnType<typeof grid>;

function candidates(grid: Grid, masks: Masks, actor: Side, pop: boolean) {
  const empty = ~(masks[1] | masks[2]);
  const steps = new Map<string, bigint>();
  for (const [column, mask] of grid.columns.entries()) {
    const free = empty & mask;
    if (free !== 0n) steps.set(String(column), free & -free);
  }
  if (pop)
    for (const [column, mask] of grid.columns.entries())
      if (masks[actor] & bit(column)) steps.set(`p${column}`, mask);
  return steps;
}

function move(
  grid: Grid,
  masks: Masks,
  actor: Side,
  { token, mask }: { token: string; mask: bigint }
) {
  if (token.startsWith('p')) {
    for (const side of [1, 2] as const)
      masks[side] =
        (masks[side] & ~mask) | ((masks[side] & mask) >> grid.stride);
  } else masks[actor] |= mask;
}

function winningDrops(
  grid: Grid,
  position: bigint,
  moves: Map<string, bigint>
) {
  return [...moves].flatMap(([token, cell]) =>
    !token.startsWith('p') && grid.winning(position | cell)
      ? [Number(token)]
      : []
  );
}

function* roundOf(
  spec: Variant,
  round: number,
  choose: (tokens: string[]) => string
) {
  const layout = grid(spec);
  const masks: Masks = { 1: 0n, 2: 0n };
  const pop = spec.config.mode === 'pop-out';
  const limit = layout.cells.length * (pop ? 2 : 1);
  for (let ply = 0; ply < limit; ply++) {
    const actor = (round + ply) % 2 === 1 ? 1 : 2;
    const next = actor === 1 ? 2 : 1;
    const options = candidates(layout, masks, actor, pop);
    const tokens = [...options.keys()];
    const token = choose(tokens);
    const threats = [
      winningDrops(layout, masks[1], options),
      winningDrops(layout, masks[2], options),
    ];
    move(layout, masks, actor, {
      token,
      mask: present(options.get(token), token),
    });
    const own = layout.winning(masks[actor]);
    const other = layout.winning(masks[next]);
    const winner = own ? actor : other ? next : 0;
    const ends =
      winner !== 0 ||
      ply + 1 === limit ||
      !candidates(layout, masks, next, pop).size;
    const winning = layout.cells.flatMap((cell, i) =>
      cell & (own || other) ? [i] : []
    );
    const board = layout.cells.map((cell) =>
      masks[1] & cell ? 1 : masks[2] & cell ? 2 : 0
    );
    yield {
      tokens,
      token,
      threats,
      next,
      winner,
      winning,
      ends,
      board,
      count: ply + 1,
    } as const;
    if (ends) return;
  }
}

type Step =
  ReturnType<typeof roundOf> extends Generator<infer Item> ? Item : never;
type Scores = [number, number];

function score(step: Step, round: number, target: number, scores: Scores) {
  if (!step.ends) return 0;
  if (target === 1) return step.winner || 3;
  if (step.winner === 1) scores[0]++;
  if (step.winner === 2) scores[1]++;
  if (scores.includes(target)) return step.winner;
  return round === target * 4 ? 3 : 0;
}

function frameOf(
  step: Step,
  round: number,
  result: 0 | Side | 3,
  scores: Scores
) {
  const reset = step.ends && !result;
  const starter = round % 2 === 1 ? 2 : 1;
  return {
    ...step,
    result,
    scores: [...scores] as const,
    round: reset ? round + 1 : round,
    roundMoves: reset ? 0 : step.count,
    turn: reset ? starter : step.next,
    board: reset ? step.board.fill(0) : step.board,
    winning: result === 1 || result === 2 ? step.winning : [],
  } as const;
}
export type Frame = ReturnType<typeof frameOf>;

export function reasonFor(spec: Variant, frame: Frame) {
  if (!frame.result) return null;
  if (spec.config.targetWins > 1)
    return frame.scores.includes(spec.config.targetWins)
      ? 'match series'
      : 'round limit';
  if (frame.winner) return spec.line === 5 ? 'five in a row' : 'four in a row';
  return frame.board.includes(0) ? 'move limit' : 'full board';
}

export function* match(
  spec: Variant,
  choose: (tokens: string[]) => string = createSeededRng(
    'rules:' + spec.tag
  ).pick
) {
  const scores: Scores = [0, 0];
  const target = spec.config.targetWins;
  for (let round = 1; round <= target * 4; round++) {
    for (const step of roundOf(spec, round, choose)) {
      const result = score(step, round, target, scores);
      yield frameOf(step, round, result, scores);
      if (result !== 0) return;
    }
  }
}
