import { t } from '@lingui/core/macro';
import { deferredComponent } from '@platform/async-client/deferred-component';
import {
  boardOnly,
  type GameFrame,
  type GamePlayerName,
  standingsByScore,
} from '@platform/turn-game-shared/game-frame';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import {
  decodePosition,
  type WordTilesPosition,
} from '@product/word-tiles-shared/word-tiles-position';
import {
  RULESET,
  seatOf,
  seatSides,
  WORD_TILES_IDS,
  type WordTilesSeatCount,
} from '@product/word-tiles-shared/word-tiles-ruleset';
import { challengeMode } from '@product/word-tiles-shared/word-tiles-settings';
import type { JSX } from '@solidjs/web';
import { tilesText } from './word-tiles-counts';
import { seatName } from './word-tiles-panels';

export const DeferredWordTilesBoard = deferredComponent(
  () => import('./word-tiles-board'),
  'WordTilesBoard'
);

function seatFigure(
  figures: readonly number[] | undefined,
  side: GameSide
): number | null {
  const seat = seatOf(side, figures?.length ?? 0);
  return seat === null ? null : (figures?.[seat] ?? null);
}

function tableStatus(
  position: WordTilesPosition,
  viewer: GameSide | null,
  nameOf: GamePlayerName
): string | null {
  if (position.ended !== null) return null;
  const side = seatSides(position.seats)[position.turn];
  const resolved = side === undefined ? '' : (nameOf(side)?.trim() ?? '');
  const name = resolved === '' ? null : resolved;
  const mine = side !== undefined && side === viewer;
  const player = name ?? seatName(position.turn);
  return [
    turnText(position, mine, player),
    endingText(position),
    bagText(position),
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

function turnText(
  position: WordTilesPosition,
  mine: boolean,
  player: string
): string {
  if (position.pending !== undefined)
    return mine ? t`Accept or challenge` : t`${player} to accept or challenge`;
  return mine ? t`Your turn` : t`${player} to play`;
}

function bagText(position: WordTilesPosition): string {
  return position.bag === 0
    ? t`Bag empty`
    : t`${tilesText(position.bag)} in the bag`;
}

const SCORELESS_WARNING = RULESET.scorelessTurnLimit / 2;

function endingText(position: WordTilesPosition): string | null {
  const left = RULESET.scorelessTurnLimit - position.scoreless;
  if (position.scoreless < SCORELESS_WARNING) return null;
  return left === 1
    ? t`1 more scoreless turn ends the game`
    : t`${left} more scoreless turns end the game`;
}

export function wordTilesFrame(
  seats: WordTilesSeatCount
): GameFrame<JSX.Element> {
  const sides = seatSides(seats);
  return {
    playfield: 'board-and-rack',
    drawOffers: (position) => decodePosition(position) !== null,
    players: { min: 2, max: 4, default: seats, modes: WORD_TILES_IDS },
    presets: [
      { id: 'classic', label: () => t`Classic · 15×15` },
      {
        id: 'mini',
        label: () => t`Quick · 11×11`,
        option: { group: 'layout', value: 'mini' },
      },
      {
        id: 'super',
        label: () => t`Super · 21×21`,
        option: { group: 'layout', value: 'super' },
      },
    ],
    options: wordOptions,
    seats: {
      stat: (position, side) => {
        const score = seatFigure(decodePosition(position)?.scores, side);
        return score === null
          ? null
          : { label: t`Score`, value: String(score) };
      },
      facts: (position, side) => {
        const tiles = seatFigure(decodePosition(position)?.racks, side);
        return tiles === null ? [] : [tilesText(tiles)];
      },
      out: () => false,
    },
    createBoard: boardOnly(DeferredWordTilesBoard),
    turnStatus: (position, viewer, _committed, nameOf) => {
      const table = decodePosition(position);
      return table === null
        ? t`This game can't be shown on this device.`
        : tableStatus(table, viewer, nameOf);
    },
    result: (position, winner) => {
      const scores = decodePosition(position)?.scores;
      return {
        scoreLabel: t`Score`,
        standings: standingsByScore({
          winner,
          sides,
          score: (side) => seatFigure(scores, side) ?? 0,
          best: 'highest',
        }),
      };
    },
  };
}

const wordOptions: GameFrame<JSX.Element>['options'] = [
  {
    kind: 'choice',
    id: 'layout',
    label: () => t`Board layout`,
    default: 'r1',
    options: [
      { value: 'r1', label: () => t`Classic · 15 × 15` },
      { value: 'mini', label: () => t`Quick · 11 × 11` },
      { value: 'modern', label: () => t`Modern · 15 × 15` },
      { value: 'super', label: () => t`Super · 21 × 21` },
    ],
    read: (text) => decodePosition(text)?.ruleset.split('.')[0] ?? 'r1',
    encode: (value) => value,
  },
  {
    kind: 'choice',
    id: 'dictionary',
    label: () => t`Dictionary`,
    default: 'full',
    options: [
      { value: 'full', label: () => t`ENABLE2K · 2–15 letters` },
      { value: 'short', label: () => t`ENABLE2K · 2–7 letters` },
    ],
    read: (text) =>
      decodePosition(text)?.ruleset.includes('.short') ? 'short' : 'full',
    encode: (value) => value,
  },
  {
    kind: 'choice',
    id: 'challenge',
    label: () => t`Word challenges`,
    default: 'strict',
    options: [
      { value: 'strict', label: () => t`Automatic · block invalid words` },
      { value: 'single', label: () => t`Single · free challenge` },
      { value: 'double', label: () => t`Double · risk your turn` },
      { value: 'five', label: () => t`Five points to the player if valid` },
    ],
    read: (text) => challengeMode(decodePosition(text)?.ruleset ?? 'r1'),
    encode: (value) => value,
  },
];
