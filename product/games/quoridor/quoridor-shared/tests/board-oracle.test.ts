import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  legalQuoridorActions,
  newQuoridor,
  playQuoridor,
  replayQuoridor,
} from '@product/quoridor-shared/quoridor';
import type { QuoridorMode } from '@product/quoridor-shared/quoridor-config';
import {
  type Quoridor,
  quoridorDistance,
} from '@product/quoridor-shared/quoridor-geometry';
import { pawnMoves } from '@product/quoridor-shared/quoridor-movement';
import {
  quoridorHillRules,
  quoridorRules,
} from '@product/quoridor-shared/quoridor-rules';
import { wallRefusal } from '@product/quoridor-shared/quoridor-walls';

const cells = Array.from({ length: 81 }, (_, i) => i);
const neighbors = cells.map((a) =>
  cells.filter(
    (b) =>
      Math.abs((a % 9) - (b % 9)) +
        Math.abs(Math.floor(a / 9) - Math.floor(b / 9)) ===
      1
  )
);
const candidates = [...'abcdefgh'].flatMap((file) =>
  [...'12345678'].flatMap((rank) => [file + rank + 'h', file + rank + 'v'])
);
function edge(a: number, b: number): number {
  return Math.min(a, b) * 100 + Math.max(a, b);
}
function cuts(action: string) {
  const sw = action.charCodeAt(0) - 97 + (Number(action[1]) - 1) * 9;
  const se = sw + 1;
  const nw = sw + 9;
  const ne = nw + 1;
  return action.endsWith('h')
    ? [edge(sw, nw), edge(se, ne)]
    : [edge(sw, se), edge(nw, ne)];
}
function distance(
  start: number,
  goal: (cell: number) => boolean,
  closed: Set<number>
) {
  const seen = new Set([start]);
  const queue = [{ cell: start, steps: 0 }];
  for (const { cell, steps } of queue) {
    if (goal(cell)) return steps;
    for (const next of present(neighbors[cell], 'board neighbors')) {
      if (seen.has(next) || closed.has(edge(cell, next))) continue;
      queue.push({ cell: next, steps: steps + 1 });
      seen.add(next);
    }
  }
  return Infinity;
}
function goal(mode: QuoridorMode, seat: number, cell: number) {
  if (mode === 'hill') return cell === 40;
  return seat === 0 ? cell >= 72 : cell <= 8;
}
function refusal(game: Quoridor, action: string) {
  const closed = new Set(cuts(action));
  for (const wall of game.walls) {
    const segments = cuts(wall);
    if (segments.some((segment) => closed.has(segment))) return 'overlap';
    if (wall.slice(0, 2) === action.slice(0, 2)) return 'crossing';
    for (const segment of segments) closed.add(segment);
  }
  const board = { ...game, walls: [...game.walls, action] };
  const actual = game.pawns.map((_, seat) => quoridorDistance(board, seat));
  const paths = game.pawns.map((cell, seat) =>
    distance(cell, (target) => goal(game.mode, seat, target), closed)
  );
  expect({ action, actual }).toEqual({ action, actual: paths });
  return paths.includes(Infinity) ? 'blocks-path' : null;
}

test('wall placement and shortest paths match independent forward searches for every seat', () => {
  const fixtures = [
    ['classic', ['d1h', 'c1v']],
    ['classic', ['d8h', 'c8v']],
    ['hill', ['a4h', 'b4v']],
    ['hill', ['h4h', 'g4v']],
    ['hill', ['d4h', 'e5h', 'd5v']],
  ] as const;
  for (const [mode, walls] of fixtures) {
    const game = replayQuoridor(mode, walls);
    const legal: string[] = [];
    const trapped: string[] = [];
    for (const action of candidates) {
      const reason = refusal(game, action);
      expect({ action, reason: wallRefusal(game, action) }).toEqual({
        action,
        reason,
      });
      expect(playQuoridor(game, action) !== null).toBe(reason === null);
      if (reason === null) legal.push(action);
      if (reason === 'blocks-path') trapped.push(action);
    }
    expect(trapped.length).toBeGreaterThan(0);
    expect(
      legalQuoridorActions(game)
        .filter((a) => a.length === 3)
        .toSorted()
    ).toEqual(legal.toSorted());
  }
});

test('wall inventories debit only the mover and never permit a sixth hill wall or a voluntary pass', () => {
  const history = [
    'a1h',
    'a4',
    'e8',
    'i4',
    'c1h',
    'a3',
    'e7',
    'i3',
    'e1h',
    'a4',
    'e8',
    'i4',
    'g1h',
    'a3',
    'e7',
    'i3',
    'a6v',
    'a4',
    'e8',
    'i4',
  ];
  const game = replayQuoridor('hill', history);
  expect(game.remaining).toEqual([0, 5, 5, 5]);
  expect(game.walls).toEqual(['a1h', 'c1h', 'e1h', 'g1h', 'a6v']);
  expect(wallRefusal(game, 'h8v')).toBe('no-walls');
  expect(playQuoridor(game, 'h8v')).toBeNull();
  expect(playQuoridor(game, 'pass')).toBeNull();
  expect(playQuoridor(game, 'd1', 1)).toBeNull();
  expect(legalQuoridorActions(game).toSorted()).toEqual(['d1', 'f1']);
  expect(playQuoridor(game, 'd1')?.remaining).toEqual([0, 5, 5, 5]);
  expect(playQuoridor(newQuoridor('hill'), 'pass')).toBeNull();
});

test('jump landings distinguish a fenced approach from a fenced exit, occupied exits and the board edge', () => {
  const classic = newQuoridor('classic');
  const face = { ...classic, pawns: [31, 40] };
  const hill = { ...newQuoridor('hill'), pawns: [21, 22, 23, 13] };
  const scenarios = [
    [face, [22, 30, 32, 49]],
    [{ ...face, walls: ['e4h'] }, [22, 30, 32]],
    [{ ...face, walls: ['e5h'] }, [22, 30, 32, 39, 41]],
    [{ ...face, walls: ['e5h', 'e4v'] }, [22, 30, 39]],
    [{ ...classic, pawns: [67, 76] }, [58, 66, 68, 75, 77]],
    [hill, [12, 20, 30, 31]],
  ] as const;
  for (const [game, expected] of scenarios) {
    expect(pawnMoves(game).toSorted((a, b) => a - b)).toEqual([...expected]);
  }
  expect(playQuoridor(face, 'e6')?.pawns).toEqual([49, 40]);
  expect(playQuoridor(face, 'd5')).toBeNull();
  expect(playQuoridor(hill, 'f3')).toBeNull();
  expect(playQuoridor(hill, 'e4')?.pawns).toEqual([31, 22, 23, 13]);
});

test('foreign modes cannot advertise any actions, history or playable turns', () => {
  for (const [rules, foreign] of [
    [quoridorRules, quoridorHillRules],
    [quoridorHillRules, quoridorRules],
  ] as const) {
    const actions = ['e2', 'a1h'];
    const save = foreign.replay(actions, 2);
    expect(foreign.recognizes(save)).toBe(true);
    expect(foreign.legal(save).length).toBeGreaterThan(0);
    expect(foreign.moves(save, '', actions)).toHaveLength(2);
    expect(rules.recognizes(save)).toBe(false);
    expect(rules.play(save, 'h8h', '', actions)).toBeNull();
    expect(rules.legal(save)).toEqual([]);
    expect(rules.moves(save, '', actions)).toEqual([]);
    const forged = rules.initial() + 'e2,e2';
    expect(rules.recognizes(forged)).toBe(false);
    expect(rules.play(forged, 'h8h', '', [])).toBeNull();
    expect(rules.legal(forged)).toEqual([]);
    expect(rules.moves(forged, '', [])).toEqual([]);
  }
});

test('every replay prefix preserves the mover and exact winner in north and east victories', () => {
  const north = 'd1,e8,d2,e7,d3,e6,d4,e5,d5,e4,d6,e3,d7,e2,d8,e1'.split(',');
  const east = 'e2,a4,e8,h5,e3,a3,e7,g5,e4,a2,e6,f5,d4,a1,d6,e5'.split(',');
  for (const [rules, mode, actions, winner, reason] of [
    [quoridorRules, 'classic', north, 'black', 'opposite row reached'],
    [quoridorHillRules, 'hill', east, 'blue', 'hill reached'],
  ] as const) {
    const sides =
      mode === 'hill'
        ? (['white', 'black', 'red', 'blue'] as const)
        : (['white', 'black'] as const);
    const prefix = 'quoridor:1:' + mode + ':';
    const records = [];
    for (const [i, action] of actions.entries()) {
      const history = actions.slice(0, i);
      const before = prefix + history.join(',');
      const after = prefix + actions.slice(0, i + 1).join(',');
      const won = i === actions.length - 1;
      expect(rules.replay(actions, i)).toBe(before);
      expect(rules.play(before, action, '', history)).toEqual({
        position: after,
        history: actions.slice(0, i + 1).join(','),
        turn: present(sides[(i + 1) % sides.length], 'next turn'),
        label: action,
        winner: won ? winner : null,
        reason: won ? reason : null,
      });
      records.push({ action, before, after, label: action });
    }
    const final = prefix + actions.join(',');
    expect(rules.replay(actions, actions.length)).toBe(final);
    expect(rules.moves(final, '', actions)).toEqual(records);
    expect(rules.legal(final)).toEqual([]);
    expect(rules.play(final, 'a1h', '', actions)).toBeNull();
    expect(rules.recognizes(final + ',a1h')).toBe(false);
    expect(() => rules.replay([...actions, 'a1h'], actions.length + 1)).toThrow(
      'Invalid Quoridor action history'
    );
    for (const invalid of [-1, 0.5, actions.length + 1]) {
      expect(() => rules.replay(actions, invalid)).toThrow(
        'Invalid Quoridor replay position'
      );
    }
  }
});

function square(cell: number) {
  return 'abcdefghi'.charAt(cell % 9) + (1 + Math.floor(cell / 9));
}
function modelLandings(game: Quoridor, closed: Set<number>) {
  const start = present(game.pawns[game.turn], 'moving pawn');
  const occupied = new Set(game.pawns);
  const connected = (at: number) =>
    present(neighbors[at], 'neighbors').filter(
      (next) => !closed.has(edge(at, next))
    );
  const landings = new Set<number>();
  for (const step of connected(start)) {
    if (!occupied.has(step)) {
      landings.add(step);
      continue;
    }
    const open = connected(step).filter((next) => !occupied.has(next));
    const jump = 2 * step - start;
    for (const target of open.includes(jump) ? [jump] : open)
      landings.add(target);
  }
  return [...landings];
}

function modelChoices(game: Quoridor) {
  const closed = new Set(game.walls.flatMap(cuts));
  const walk = modelLandings(game, closed);
  const walls =
    game.remaining[game.turn] === 0
      ? []
      : candidates.filter((action) => refusal(game, action) === null);
  const cost = (cell: number) =>
    distance(cell, (target) => goal(game.mode, game.turn, target), closed);
  const moves = walk.toSorted((a, b) => cost(a) - cost(b)).map(square);
  const legal = [...moves, ...walls];
  if (!legal.length && game.mode === 'hill') legal.push('pass');
  return { moves, walls, legal };
}

function modelStep(state: Quoridor, action: string): Quoridor {
  const { turn, mode } = state;
  const pawns = [...state.pawns];
  const remaining = [...state.remaining];
  const walls = [...state.walls];
  const target = cells.find((cell) => square(cell) === action);
  if (target !== undefined) pawns[turn] = target;
  else if (action !== 'pass') {
    remaining[turn] = present(remaining[turn], 'walls left') - 1;
    walls.push(action);
  }
  return {
    ...state,
    pawns,
    walls,
    remaining,
    actions: [...state.actions, action],
    turn: (turn + 1) % pawns.length,
    winner: target !== undefined && goal(mode, turn, target) ? turn : null,
  };
}

function initialModel(mode: QuoridorMode): Quoridor {
  const pawns = mode === 'classic' ? [4, 76] : [4, 36, 76, 44];
  const { size, startingWalls } = newQuoridor(mode);
  return {
    mode,
    size,
    startingWalls,
    pawns,
    remaining: pawns.map(() => 20 / pawns.length),
    actions: [],
    turn: 0,
    walls: [],
    winner: null,
  };
}

function generatedMatch(
  mode: QuoridorMode,
  opening: string[],
  draws: number[]
) {
  const rules = mode === 'classic' ? quoridorRules : quoridorHillRules;
  let game = initialModel(mode);
  const prefix = 'quoridor:1:' + mode + ':';
  const records = [];
  for (let i = 0; i < 80; i++) {
    const before = prefix + game.actions.join(',');
    const { moves, walls, legal } = modelChoices(game);
    expect(rules.legal(before).toSorted()).toEqual(legal.toSorted());
    const draw = draws[i - opening.length];
    const choice = draw === undefined ? moves[0] : walls[draw % walls.length];
    const action = present(
      opening[i] ?? choice ?? legal[0],
      'available action'
    );
    expect(legal).toContain(action);
    const previous = game;
    game = modelStep(previous, action);
    const after = prefix + game.actions.join(',');
    records.push({ action, before, after, label: action });
    const played = rules.play(
      before,
      action,
      previous.actions.join(','),
      previous.actions
    );
    expect(played?.position).toBe(after);
    expect(played?.turn).toBe(seats[game.turn]);
    expect(played?.winner).toBe(
      game.winner === null ? null : seats[game.winner]
    );
    expect(replayQuoridor(mode, game.actions)).toEqual(game);
    expect(rules.replay(game.actions, i + 1)).toBe(after);
    if (game.winner !== null) {
      expect(rules.legal(after)).toEqual([]);
      expect(rules.moves(after, game.actions.join(','), game.actions)).toEqual(
        records
      );
      expect(rules.play(after, 'e2', '', game.actions)).toBeNull();
      expect(() => rules.replay([...game.actions, 'e2'], i + 2)).toThrow(
        'Invalid Quoridor action history'
      );
      return;
    }
  }
  throw new Error('Model match did not reach a goal');
}

const seats = ['white', 'black', 'red', 'blue'] as const;
for (const [mode, opening] of [
  ['classic', 'e2,e8,e3,e7,e4,e6,e5,e4'],
  ['classic', 'e2,e8,e3,e7,e4,e6,e5,e6h,f6'],
  ['hill', 'e2,b5,e8,h5,e3,c5,e7,g5,e4,d5,e6,f5'],
  ['hill', 'e2,b5,e8,h5,e3,c5,e7,g5,d1h,d5,e8,h5'],
] as const) {
  test('independent complete ' + mode + ' match after ' + opening, () => {
    for (const draws of [
      [27, 12, 53, 81],
      [87, 61, 28, 113, 15, 72, 110, 40],
    ])
      generatedMatch(mode, opening.split(','), draws);
  });
}
