import type { PlayableGame } from '@libs/game-session-harness-ts/harness-game';
import {
  quoridorFourGameShared,
  quoridorGameShared,
  quoridorHillGameShared,
} from '@libs/quoridor-shared-ts/quoridor-game';

const CLASSIC_VICTORY = [
  'e2',
  'd9',
  'e3',
  'd8',
  'e4',
  'd7',
  'e5',
  'd6',
  'e6',
  'd5',
  'e7',
  'd4',
  'e8',
  'd3',
  'e9',
] as const;
const HILL_VICTORY = [
  'e2',
  'a4',
  'e8',
  'i4',
  'e3',
  'a3',
  'e7',
  'i3',
  'e4',
  'a2',
  'e6',
  'i2',
  'e5',
] as const;

const FOUR_VICTORY = [
  'e2',
  'a4',
  'd9',
  'i4',
  'e3',
  'a3',
  'd8',
  'i3',
  'e4',
  'a2',
  'd7',
  'i2',
  'e5',
  'a1',
  'd6',
  'i1',
  'e6',
  'b1',
  'd5',
  'h1',
  'e7',
  'c1',
  'd4',
  'g1',
  'e8',
  'b1',
  'd3',
  'h1',
  'e9',
] as const;

export const QUORIDOR_PLAYABLE: PlayableGame = {
  label: 'Classic Quoridor',
  shared: quoridorGameShared,
  fixtures: {
    firstSideVictory: CLASSIC_VICTORY,
    outOfTurnOpening: 'Quoridor turn: South',
    firstSideVictoryLabels: CLASSIC_VICTORY,
    refusedOpenings: ['e3', 'j1', 'a9h', ''],
  },
};

export const QUORIDOR_FOUR_PLAYABLE: PlayableGame = {
  label: 'Four-Player Quoridor',
  shared: quoridorFourGameShared,
  fixtures: {
    firstSideVictory: FOUR_VICTORY,
    outOfTurnOpening: 'Quoridor turn: South',
    firstSideVictoryLabels: FOUR_VICTORY,
    refusedOpenings: ['e3', 'j1', 'a9h', ''],
  },
};

export const QUORIDOR_HILL_PLAYABLE: PlayableGame = {
  label: 'Four-Player King of the Hill',
  shared: quoridorHillGameShared,
  fixtures: {
    firstSideVictory: HILL_VICTORY,
    outOfTurnOpening: 'Quoridor turn: South',
    firstSideVictoryLabels: HILL_VICTORY,
    refusedOpenings: ['e3', 'j1', 'a9h', ''],
  },
};
