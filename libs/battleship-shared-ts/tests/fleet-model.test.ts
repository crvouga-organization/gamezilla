import { expect, test } from 'bun:test';
import {
  type BattleshipSide,
  decodeBattleshipPosition,
  replayBattleship,
} from '@libs/battleship-shared-ts/battleship-position';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { createSeededRng } from '@pkgs/uuid-shared-ts/seeded-rng';
import {
  occupancy,
  other,
  point,
  rules,
  seededFleets,
  setupRules,
  token,
} from './battleship-oracle';

const board = Array.from({ length: 100 }, (_, n) =>
  token({ c: n % 10, r: Math.floor(n / 10) })
);
const offsets: Record<string, readonly (readonly [number, number])[]> = {
  single: [],
  radar: [],
  row: [
    [-1, 0],
    [1, 0],
  ],
  column: [
    [0, -1],
    [0, 1],
  ],
  pulse: [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
};

function attacker(fleet: string, powered: boolean) {
  return {
    enemy: occupancy(fleet),
    open: new Set(board),
    hits: 0,
    powers: new Set(powered ? ['row', 'column', 'pulse', 'radar'] : []),
  };
}
type Attacker = ReturnType<typeof attacker>;
function choices(side: Attacker) {
  const open = [...side.open];
  return [
    ...open,
    ...[...side.powers].flatMap((power) =>
      open.map((cell) => power + '/' + cell)
    ),
  ];
}
function outcome(side: Attacker, cell: string, reveal: boolean) {
  side.open.delete(cell);
  const ship = side.enemy.get(cell);
  if (!ship) return cell + ':miss';
  side.hits++;
  const hull = [...side.enemy]
    .filter(([, id]) => id === ship)
    .map(([at]) => at);
  if (hull.some((at) => side.open.has(at))) return cell + ':hit';
  return cell + ':sunk:' + ship + (reveal ? ':' + hull.join('+') : '');
}
function around(anchor: { c: number; r: number }): string[] {
  return [-1, 0, 1].flatMap((dc) =>
    [-1, 0, 1].map((dr) => token({ c: anchor.c + dc, r: anchor.r + dr }))
  );
}
function radarReading(side: Attacker, anchor: { c: number; r: number }) {
  const cells = around(anchor);
  const contacts = cells.filter((at) => side.enemy.has(at)).length;
  return { cells, contacts };
}
function volley(side: Attacker, cells: readonly string[], mode: string) {
  const shots: string[] = [];
  for (const at of cells) {
    if (side.open.has(at)) shots.push(outcome(side, at, mode === 'classic'));
    if (side.hits === 17) break;
  }
  return shots;
}
function fire(side: Attacker, proposal: string, mode: string) {
  const [first, second] = proposal.split('/');
  const round = second ? present(first, 'power') : 'single';
  const anchor = second ?? proposal;
  const { c, r } = point(anchor);
  const adjacent = present(offsets[round], 'offsets').map(([dc, dr]) =>
    token({ c: c + dc, r: r + dr })
  );
  const reading = round === 'radar' ? radarReading(side, { c, r }) : null;
  side.powers.delete(round);
  const shots = volley(side, [anchor, ...adjacent], mode);
  if (reading !== null) {
    if (reading.contacts === 0)
      for (const at of reading.cells) side.open.delete(at);
    return `${mode + '/radar/' + shots.join('+') + '@'}${reading.contacts}`;
  }
  return mode === 'classic'
    ? shots.join('')
    : mode + '/' + round + '/' + shots.join('+');
}
function match(mode: string, seed: string) {
  const { pick } = createSeededRng(seed);
  const fleets = seededFleets(seed);
  const powered = ['combo', 'arcade'].includes(mode);
  const streak = ['streak', 'combo'].includes(mode);
  const shooters = {
    white: attacker(fleets.black, powered),
    black: attacker(fleets.white, powered),
  };
  const start = mode === 'classic' ? 'bs:1:' : 'bs:2:' + mode + ':';
  let turn: BattleshipSide = 'white';
  let position = start;
  const history: string[] = [];
  for (let ply = 0; ply < 200; ply++) {
    const side: Attacker = shooters[turn];
    const legal = choices(side);
    expect(rules.legal(position)).toEqual(legal);
    const proposal = pick(legal);
    const previous = side.hits;
    const action = fire(side, proposal, mode);
    expect(setupRules.resolve(position, proposal, fleets)).toBe(action);
    expect(setupRules.resolve(position, action, fleets)).toBeNull();
    const result = present(
      rules.play(position, action, '', history),
      'legal move'
    );
    history.push(action);
    position = start + history.join(',');
    const winner = side.hits === 17 ? turn : null;
    if (!streak || side.hits === previous || winner) turn = other(turn);
    expect(result.position).toBe(position);
    expect(result.turn).toBe(turn);
    expect(result.winner).toBe(winner);
    if (winner || ply % 37 === 0) {
      expect(replayBattleship(history)).toEqual(
        decodeBattleshipPosition(position)
      );
      expect(rules.replay(history, history.length)).toBe(position);
    }
    if (winner) {
      expect(rules.legal(position)).toEqual([]);
      expect(setupRules.resolve(position, 'a1', fleets)).toBeNull();
      expect(rules.play(position, action, '', history)).toBeNull();
      return;
    }
  }
  throw new Error('No winner after exhausting the board');
}
for (const mode of ['classic', 'streak', 'arcade', 'combo']) {
  for (const seed of ['reef', 'ferry', 'shoal', 'atoll']) {
    test(
      mode +
        ' public match agrees with private occupancy and target model, seed ' +
        seed,
      () => match(mode, seed)
    );
  }
}
