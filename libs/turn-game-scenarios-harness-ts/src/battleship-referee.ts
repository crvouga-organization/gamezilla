import type { BattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import {
  readBattleshipPosition,
  replayBattleship,
} from '@libs/battleship-shared-ts/battleship-position';
import { blockedTargetCells } from '@libs/battleship-shared-ts/position-helpers';
import { chosen, nextPick } from '@libs/game-scenarios-harness-ts/draws';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Attack, Sea, Ship, Side } from './battleship-sea';
import {
  attacked,
  cellsOf,
  fleetIn,
  follows,
  openCells,
  POWERS,
  placedFairly,
  rival,
  shotsInSalvo,
  warRules,
} from './battleship-sea';
import type { Afresh, Answered, Referee } from './referee';
import type { Result, Secret } from './secret-play';

const SIDES = ['white', 'black'] as const;

function open(position: string, secret: Secret): Sea {
  const rules = warRules(position);
  const setups =
    typeof secret === 'object' && secret !== null
      ? secret
      : { white: '', black: '' };
  const fleets = {
    white: fleetIn(setups.white),
    black: fleetIn(setups.black),
  };
  const attack: Attack = {
    marks: new Map(),
    water: new Set(),
    powers: rules.powers === 'one of each' ? POWERS : [],
    drop: null,
  };
  return {
    rules,
    fleets,
    attacks: { white: attack, black: attack },
    turn: 'white',
    verdict: { winner: null, reason: null },
    fault: SIDES.every((side) => placedFairly(fleets[side], rules))
      ? ''
      : 'a random fleet breaks the placing rules',
  };
}

function collected(
  sea: Sea,
  attack: Attack,
  earned: string | undefined
): Attack | null {
  const { drop, marks, water, powers } = attack;
  const taken =
    drop !== null && marks.has(drop) && !sea.attacks[sea.turn].marks.has(drop);
  if (taken !== (earned !== undefined)) return null;
  if (earned === undefined)
    return drop !== null && (marks.has(drop) || water.has(drop))
      ? { ...attack, drop: null }
      : attack;
  return powers.includes(earned) || !POWERS.some((power) => power === earned)
    ? null
    : { ...attack, drop: null, powers: [...powers, earned] };
}

function play(sea: Sea, proposal: string, { action }: Result): Sea {
  const result = attacked(sea, proposal);
  if (sea.rules.powers !== 'earned') return result.sea;
  const [, earned] = /\*([a-z]+)/.exec(action) ?? [];
  const [, spawned] = /\?([a-l]\d+)/.exec(action) ?? [];
  const own = collected(sea, result.attack, earned);
  if (own === null)
    return { ...result.sea, fault: 'a power was given against the rules' };
  const attacks = { ...result.sea.attacks, [sea.turn]: own };
  const after = { ...result.sea, attacks };
  if (spawned === undefined) return after;
  const receiver = attacks[result.next];
  const fair =
    after.verdict.winner === null &&
    receiver.drop === null &&
    receiver.powers.length < POWERS.length &&
    openCells(after).includes(spawned);
  return {
    ...after,
    attacks: {
      ...attacks,
      [result.next]: { ...receiver, drop: spawned },
    },
    fault: fair ? after.fault : 'a drop appeared against the rules',
  };
}

function salvo(cells: readonly string[]): string {
  return cells.length === 1
    ? present(cells[0], 'the only cell of the salvo')
    : `salvo/${cells.join('+')}`;
}

function turned<T>(items: readonly T[], pick: number): readonly T[] {
  const from = items.length === 0 ? 0 : pick % items.length;
  return [...items.slice(from), ...items.slice(0, from)];
}

function legal(sea: Sea): readonly string[] {
  if (sea.verdict.winner !== null) return [];
  const open = openCells(sea);
  const shots =
    sea.rules.turns === 'salvo'
      ? [salvo(open.slice(0, shotsInSalvo(sea)))]
      : open;
  return [
    ...shots,
    ...sea.attacks[sea.turn].powers.flatMap((power) =>
      open.map((cell) => `${power}/${cell}`)
    ),
  ];
}

function onTarget(sea: Sea, pick: number): string | null {
  const open = openCells(sea);
  const ships = sea.fleets[rival(sea.turn)].flatMap(({ cells }) => cells);
  const good = open.filter((cell) => ships.includes(cell));
  if (sea.rules.turns !== 'salvo') return chosen(good, pick);
  const others = open.filter((cell) => !ships.includes(cell));
  return salvo(
    [...turned(good, pick), ...turned(others, pick)].slice(0, shotsInSalvo(sea))
  );
}

type Berth = {
  readonly name: string;
  readonly bow: string;
  readonly down: boolean;
};

function berthOf({ name, cells }: Ship): Berth {
  const [bow = '', next = ''] = cells;
  return { name, bow, down: next.charAt(0) === bow.charAt(0) };
}

function setupOf(berths: readonly Berth[]): string {
  const places = berths.map(
    ({ name, bow, down }) => `${name}@${bow}${down ? 'v' : 'h'}`
  );
  return `fleet:${places.join(';')}`;
}

function someFleet({ fleets, rules }: Sea, pick: number): string {
  const berths = fleets[chosen(SIDES, pick)].map(berthOf);
  const next = nextPick(pick);
  const one = chosen(berths, next);
  const other = chosen(berths, nextPick(next));
  const cell = chosen(cellsOf(rules.size + 1), nextPick(nextPick(next)));
  const changed = (berth: Partial<Berth>): readonly Berth[] =>
    berths.map((own) => (own === one ? { ...own, ...berth } : own));
  return setupOf(
    chosen(
      [
        changed({ bow: other.bow }),
        changed({ bow: cell }),
        changed({ down: !one.down }),
        changed({ name: other.name }),
        berths.filter((own) => own !== one),
        [...berths, one],
        [...berths].reverse(),
      ],
      pick
    )
  );
}

function fleetText(fleet: readonly Ship[]): string {
  return fleet
    .map(({ name, cells }) => `${name} ${cells.join('+')}`)
    .sort()
    .join('; ');
}

function namesIn(fleet: readonly Ship[]): string {
  return fleet
    .map(({ name }) => name)
    .sort()
    .join(' ');
}

type Volley = {
  readonly head: string;
  readonly shots: readonly string[];
  readonly tail: string;
};

function volleyIn(action: string): Volley {
  const at = action.lastIndexOf('/') + 1;
  const [, body = '', tail = ''] =
    /^([^@*?~]*)(.*)$/.exec(action.slice(at)) ?? [];
  return {
    head: action.slice(0, at),
    shots: body.split(/\+(?=[a-l]\d+:)/),
    tail,
  };
}

function sinking(cell: string, name: string, cells: readonly string[]): string {
  return `${cell}:sunk:${name}:${cells.join('+')}`;
}

function outcomes(sea: Sea, proposal: string): readonly string[] {
  const { attacks, fleets, turn } = sea;
  const known = attacks[turn].marks.size;
  return [...attacked(sea, proposal).attack.marks]
    .slice(known)
    .map(([cell, mark]) => {
      const ship = fleets[rival(turn)].find(({ cells }) =>
        cells.includes(cell)
      );
      return mark === 'sunk' && ship !== undefined
        ? sinking(cell, ship.name, ship.cells)
        : `${cell}:${mark}`;
    });
}

function isGone({ attacks, turn }: Sea, { cells }: Ship): boolean {
  return cells.every((cell) => attacks[turn].marks.has(cell));
}

function earlySinking(sea: Sea, shot: string): readonly string[] {
  const [cell = '', outcome] = shot.split(':');
  const ship = sea.fleets[rival(sea.turn)].find(({ cells }) =>
    cells.includes(cell)
  );
  return ship === undefined || outcome !== 'hit'
    ? []
    : [sinking(cell, ship.name, ship.cells)];
}

function impossibleSinkings(sea: Sea, position: string): readonly string[] {
  const { attacks, fleets, rules, turn } = sea;
  const { marks } = attacks[turn];
  const fleet = fleets[rival(turn)];
  const wrecks = fleet.filter((ship) => isGone(sea, ship));
  if (wrecks.length === 0) return [];
  const names = wrecks.map(({ name }) => name);
  const shownCells = wrecks
    .map(({ cells }) => cells)
    .filter((cells) => position.includes(`:${cells.join('+')}`))
    .flat();
  const open = openCells(sea);
  const isStruck = (cell: string): boolean =>
    marks.has(cell) && marks.get(cell) !== 'miss';
  return fleet
    .flatMap(({ name }) =>
      cellsOf(rules.size).flatMap((bow) =>
        fleetIn(`fleet:${name}@${bow}h;${name}@${bow}v`)
      )
    )
    .filter(
      ({ name, cells }) =>
        names.includes(name) || cells.some((at) => shownCells.includes(at))
    )
    .flatMap(({ name, cells }) => {
      const [cell = '', ...others] = cells.filter((at) => !isStruck(at));
      return others.length === 0 && open.includes(cell)
        ? [sinking(cell, name, cells)]
        : [];
    });
}

function forbiddenPowers(
  sea: Sea,
  mode: string,
  cell: string
): readonly string[] {
  return POWERS.filter(
    (power) =>
      power !== 'radar' && !sea.attacks[sea.turn].powers.includes(power)
  ).map(
    (power) => `${mode}/${power}/${outcomes(sea, `${power}/${cell}`).join('+')}`
  );
}

function forged(
  sea: Sea,
  { position, action }: Answered,
  pick: number
): string | null {
  const [, version, mode = ''] = position.split(':');
  const cell = chosen(openCells(sea), pick);
  if (action === null)
    return `${version === '1' ? '' : `${mode}/single/`}${cell}:miss`;
  const { head, shots, tail } = volleyIn(action);
  const [first = '', second = '', third, ...others] = shots;
  const volleys: readonly (readonly (readonly string[])[])[] = [
    shots.length > 1 ? [shots.slice(0, -1)] : [],
    third === undefined || head.includes('/salvo/')
      ? []
      : [[first, third, second, ...others]],
    shots.flatMap((shot) =>
      earlySinking(sea, shot).map((claim) =>
        shots.map((own) => (own === shot ? claim : own))
      )
    ),
    impossibleSinkings(sea, position).map((claim) => [
      claim,
      ...shots.slice(1),
    ]),
  ];
  const kinds = [
    ...volleys.map((kind) =>
      kind.map((volley) => `${head}${volley.join('+')}${tail}`)
    ),
    version === '1' ? [] : forbiddenPowers(sea, mode, cell),
  ].filter((claims) => claims.length > 0);
  return kinds.length === 0
    ? null
    : chosen(chosen(kinds, pick), nextPick(pick));
}

function candidate(sea: Sea, pick: number): string {
  const next = nextPick(pick);
  if (next % 17 === 0) return `${chosen(openCells(sea), pick)}/a1`;
  const all = [
    ...cellsOf(sea.rules.size),
    'a0',
    'm3',
    `a${String(sea.rules.size + 1)}`,
    '',
  ];
  const cell = chosen(all, next);
  if (next % 5 === 0)
    return `${chosen(POWERS, pick)}/${cell}${next % 3 === 0 ? '/a1' : ''}`;
  if (sea.rules.turns !== 'salvo' && next % 11 !== 0) return cell;
  const extra = next % 7 === 0 ? 1 : 0;
  return salvo(
    turned(next % 9 === 0 ? all : openCells(sea), nextPick(next)).slice(
      0,
      Math.max(1, shotsInSalvo(sea) + extra)
    )
  );
}

type Shown = {
  readonly marks: readonly string[];
  readonly closed: readonly string[];
  readonly powers: readonly string[];
  readonly drop: string | null;
};

function shownText(
  sides: Readonly<Record<Side, Shown>>,
  fault: string
): string {
  return SIDES.map((side) => {
    const { marks, closed, powers, drop } = sides[side];
    return `${side}: ${[...marks].sort().join(' ')}; closed ${[...closed].sort().join(' ')}; powers ${[...powers].sort().join(' ')}; drop ${drop ?? 'none'}`;
  })
    .concat(fault === '' ? [] : [fault])
    .join('\n');
}

function boardText({ attacks, fleets, fault }: Sea): string {
  const side = (of: Side): Shown => {
    const { marks, water, powers, drop } = attacks[of];
    const sunk = (cell: string): string =>
      fleets[rival(of)].find(({ cells }) => cells.includes(cell))?.name ?? '';
    return {
      marks: [...marks].map(([cell, mark]) =>
        mark === 'sunk' ? `${cell} sunk ${sunk(cell)}` : `${cell} ${mark}`
      ),
      closed: [...new Set([...marks.keys(), ...water])],
      powers,
      drop,
    };
  };
  return shownText({ white: side('white'), black: side('black') }, fault);
}

function battleText(battle: BattleshipPosition, position: string): string {
  const { powers } = warRules(position);
  const side = (of: Side): Shown => ({
    marks: battle.shots[of].map(({ cell, outcome, ship }) =>
      outcome === 'sunk' ? `${cell} sunk ${ship ?? ''}` : `${cell} ${outcome}`
    ),
    closed: [...blockedTargetCells(battle.shots[of], battle.mode)],
    powers:
      powers === 'one of each'
        ? POWERS.filter((power) => !battle.spent?.[of].includes(power))
        : (battle.inventory?.[of] ?? []),
    drop: battle.drops?.[of] ?? null,
  });
  return shownText({ white: side('white'), black: side('black') }, '');
}

function shown(position: string): string {
  return battleText(
    present(
      readBattleshipPosition(position) ?? undefined,
      'a Battleship position'
    ),
    position
  );
}

function readAfresh(
  record: readonly string[],
  position: string
): Afresh | null {
  const battle = replayBattleship(
    record,
    readBattleshipPosition(position)?.mode
  );
  return battle === null
    ? null
    : {
        board: battleText(battle, position),
        turn: battle.turn,
        winner: battle.winner,
      };
}

export const BATTLESHIP_REFEREE: Referee<Sea> = {
  options: [
    'board=8.432',
    'board=10.4332221111',
    'board=12.543322211',
    'streak',
    'salvo',
    'powers-on',
    'powers-drops',
    'no-touch',
    'touching',
    'size=8',
    'size=12',
    'hull1=3',
    'hull5=0',
    'alternate',
    'powers-off',
  ],
  open,
  allows: follows,
  legal,
  offersSome: ({ rules }) => rules.turns === 'salvo',
  play,
  nearer: onTarget,
  candidate,
  turn: ({ turn }) => turn,
  verdict: ({ verdict }) => verdict,
  board: boardText,
  shown,
  prepared: {
    candidate: someFleet,
    allows: ({ fleets, rules }, setup) => {
      const fleet = fleetIn(setup);
      return (
        namesIn(fleet) === namesIn(fleets.white) && placedFairly(fleet, rules)
      );
    },
    reads: (setup) => fleetText(fleetIn(setup)),
  },
  forged,
  readAfresh,
};
