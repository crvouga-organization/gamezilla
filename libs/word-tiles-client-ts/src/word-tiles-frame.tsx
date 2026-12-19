import {
  decodePosition,
  type WordTilesPosition,
} from '@libs/word-tiles-shared-ts/word-tiles-position';
import {
  seatOf,
  seatSides,
  WORD_TILES_IDS,
  type WordTilesSeatCount,
} from '@libs/word-tiles-shared-ts/word-tiles-ruleset';
import { challengeMode } from '@libs/word-tiles-shared-ts/word-tiles-settings';
import { t } from '@lingui/core/macro';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import {
  boardOnly,
  type GameFrame,
  type GamePlayerName,
  standingsByScore,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import type { JSX } from '@solidjs/web';
import { seatName } from './word-tiles-panels';

const WordTilesBoard = deferredComponent(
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
  const turn =
    side !== undefined && side === viewer
      ? t`Your turn`
      : t`${name ?? seatName(position.turn)} to play`;
  const bag = t`${position.bag} tiles in the bag`;
  const scoreless =
    position.scoreless > 0
      ? ` · ${t`${position.scoreless} of 6 scoreless turns`}`
      : '';
  return `${turn} · ${bag}${scoreless}`;
}

export function wordTilesFrame(
  seats: WordTilesSeatCount
): GameFrame<JSX.Element> {
  const sides = seatSides(seats);
  return {
    playfield: 'board-and-rack',
    drawOffers: (position) => decodePosition(position) !== null,
    players: { min: 2, max: 4, default: seats, modes: WORD_TILES_IDS },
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
        return tiles === null ? [] : [t`${tiles} tiles`];
      },
      out: () => false,
    },
    createBoard: boardOnly(WordTilesBoard),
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
