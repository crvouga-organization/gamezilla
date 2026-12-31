import { connectFourGameShared } from '@product/connect-four-shared/connect-four-game';
import type { PlayableGame } from '@product/game-session-harness/harness-game';
import { CONNECT_FOUR_FIXTURES } from './connect-four-fixtures';

export const CONNECT_FOUR_PLAYABLE: PlayableGame = {
  label: 'Connect Four',
  shared: connectFourGameShared,
  fixtures: {
    firstSideVictory: ['0', '1', '0', '1', '0', '1', '0'],
    firstSideVictoryLabels: ['1', '2', '1', '2', '1', '2', '1'],
    refusedOpenings: ['7', '-1', '00', 'a'],
    publicFinalPosition: true,
    drawByRules: CONNECT_FOUR_FIXTURES.draw.map(String),
    secondSideCannotWin: CONNECT_FOUR_FIXTURES.onlyFirstSideCanWin.map(String),
  },
};
