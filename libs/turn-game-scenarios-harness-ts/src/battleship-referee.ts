import { readBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import { blockedTargetCells } from '@libs/battleship-shared-ts/position-helpers';
import { chosen, nextPick } from '@libs/game-scenarios-harness-ts/draws';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Attack, Sea, Side } from './battleship-sea';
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
import type { Referee } from './referee';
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

function turned(cells: readonly string[], pick: number): readonly string[] {
  const from = cells.length === 0 ? 0 : pick % cells.length;
  return [...cells.slice(from), ...cells.slice(0, from)];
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

function candidate(sea: Sea, pick: number): string {
  const next = nextPick(pick);
  const all = [
    ...cellsOf(sea.rules.size),
    'a0',
    'm3',
    `a${String(sea.rules.size + 1)}`,
    '',
  ];
  const cell = chosen(all, next);
  if (next % 5 === 0) return `${chosen(POWERS, pick)}/${cell}`;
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

function shown(position: string): string {
  const battle = present(
    readBattleshipPosition(position) ?? undefined,
    'a Battleship position'
  );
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
};
