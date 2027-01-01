import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  boardOnly,
  fixedPlayers,
  type GameFrame,
  type GameOptionGroup,
  standingsFromWinner,
} from '@platform/turn-game-shared/game-frame';
import {
  requireTwoPlayerSide,
  TWO_PLAYER_SIDES,
} from '@platform/turn-game-shared/game-rules';
import {
  boardFor,
  fleetArt,
  PRESETS,
} from '@product/battleship-shared/battleship-board';
import { sunkShipCells } from '@product/battleship-shared/battleship-intel';
import {
  type BattleshipPosition,
  decodeBattleshipPosition,
  readBattleshipPosition,
} from '@product/battleship-shared/battleship-position';
import {
  powerRuleOf,
  turnRuleOf,
} from '@product/battleship-shared/battleship-salvo';
import { isNoTouch } from '@product/battleship-shared/battleship-spacing';
import {
  BATTLESHIP_PREFIX,
  otherSide,
} from '@product/battleship-shared/shot-codec';
import type { JSX } from '@solidjs/web';
import { statusText } from './battleship-status';

export const DeferredBattleshipBoard = deferredComponent(
  () => import('./battleship-board'),
  'BattleshipBoard'
);

function battle(position: string): BattleshipPosition {
  return (
    readBattleshipPosition(position) ??
    decodeBattleshipPosition(BATTLESHIP_PREFIX)
  );
}

function hullCount(
  length: number,
  max: number,
  initial: number
): GameOptionGroup {
  return {
    kind: 'count',
    id: `hull${length}`,
    label: () => t`Ships of length ${length}`,
    min: 0,
    max,
    default: initial,
    read: (position) =>
      boardFor(battle(position).mode).ships.filter(
        (ship) => ship.length === length
      ).length,
    encode: (value) => `hull${length}=${value}`,
  };
}
function fleet(value: Parameters<typeof fleetArt>[0], label: () => string) {
  return { value, label, art: fleetArt(value) };
}
function preset(value: string, label: () => string) {
  return { value, label };
}
export const battleshipFrame: GameFrame<JSX.Element> = {
  drawOffers: false,
  players: fixedPlayers(2),
  presets: [
    { id: 'classic', label: () => t`Classic · 10×10` },
    {
      id: 'quick',
      label: () => t`Quick · 8×8`,
      option: { group: 'fleet', value: PRESETS.quick },
    },
    {
      id: 'armada',
      label: () => t`Armada · 12×12`,
      option: { group: 'fleet', value: PRESETS.armada },
    },
  ],
  options: [
    {
      kind: 'choice',
      id: 'fleet',
      label: () => t`Board and fleet`,
      default: PRESETS.classic,
      options: [
        fleet(PRESETS.quick, () => t`Quick · 8×8 · 4–3–2`),
        fleet(PRESETS.classic, () => t`Classic · 10×10 · 5–4–3–3–2`),
        fleet(
          PRESETS.russian,
          () => t`Russian · 10×10 · 10 ships, no touching`
        ),
        fleet(PRESETS.armada, () => t`Armada · 12×12 · 9 ships`),
        fleet('custom', () => t`Custom fleet`),
      ],
      read: (position) => {
        const key = boardFor(battle(position).mode).key;
        return Object.values(PRESETS).some((value) => value === key)
          ? key
          : 'custom';
      },
      encode: (value) =>
        value === 'custom' ? 'board=10.543322' : 'board=' + value,
    },
    {
      kind: 'choice',
      id: 'turns',
      label: () => t`Turn rule`,
      default: 'alternate',
      options: [
        { value: 'alternate', label: () => t`One round per turn` },
        { value: 'streak', label: () => t`Play again on a hit` },
        { value: 'salvo', label: () => t`Salvo · one shot per ship afloat` },
      ],
      read: (position) => turnRuleOf(battle(position).mode),
      encode: (value) => value,
    },
    {
      kind: 'choice',
      id: 'rounds',
      label: () => t`Power-ups`,
      default: 'powers-off',
      options: [
        { value: 'powers-off', label: () => t`Off` },
        { value: 'powers-on', label: () => t`Arcade · one of each` },
        { value: 'powers-drops', label: () => t`Drops · shoot ? to earn` },
      ],
      read: (position) => {
        const rule = powerRuleOf(battle(position).mode);
        if (rule === 'drops') return 'powers-drops';
        return rule === 'arcade' ? 'powers-on' : 'powers-off';
      },
      encode: (value) => value,
    },
    {
      kind: 'choice',
      id: 'spacing',
      label: () => t`Ship spacing`,
      default: 'touching',
      options: [
        { value: 'touching', label: () => t`May touch` },
        {
          value: 'no-touch',
          label: () => t`1-cell gap`,
        },
      ],
      read: (position) =>
        isNoTouch(battle(position).mode) ? 'no-touch' : 'touching',
      encode: (value) => value,
    },
    {
      kind: 'choice',
      id: 'size',
      label: () => t`Grid size`,
      default: '10',
      options: [8, 10, 12].map((n) => preset(String(n), () => t`${n}×${n}`)),
      read: (position) => String(boardFor(battle(position).mode).size),
      encode: (value) => 'size=' + value,
    },
    hullCount(5, 1, 1),
    hullCount(4, 1, 1),
    hullCount(3, 2, 2),
    hullCount(2, 3, 1),
    hullCount(1, 4, 0),
  ],
  seats: {
    stat: (position, side) => {
      const state = battle(position);
      const incoming = state.shots[otherSide(requireTwoPlayerSide(side))];
      return {
        label: state.winner === null ? t`Ships` : t`Final ships`,
        value: String(
          boardFor(state.mode).ships.length - sunkShipCells(incoming).size
        ),
      };
    },
    facts: () => [],
    out: () => false,
  },
  createBoard: boardOnly(DeferredBattleshipBoard),
  turnStatus: (position, viewer, _committed, nameOf) =>
    statusText(battle(position), viewer, nameOf),
  result: (_position, winner) => ({
    scoreLabel: null,
    standings: standingsFromWinner(winner, TWO_PLAYER_SIDES),
  }),
};
