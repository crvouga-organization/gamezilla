import { connectFourGameClient } from '@product/connect-four-client/connect-four-game-client';
import type { TurnHarnessGame } from '@product/game-session-harness/harness-game';
import {
  assertHarnessGame,
  sameCuesEveryMove,
} from '@product/game-session-harness/harness-game';
import { CONNECT_FOUR_ACTIONS } from './connect-four-actions';
import { establishConnectFourBotPosition } from './connect-four-bots';
import { CONNECT_FOUR_PLAYABLE } from './connect-four-playable';
import { readConnectFourRecord } from './connect-four-record-reading';

export const CONNECT_FOUR_HARNESS_GAME: TurnHarnessGame = assertHarnessGame({
  ...CONNECT_FOUR_PLAYABLE,
  client: connectFourGameClient,
  configurationChoices: ['pop-out', '9x7-5'],
  actions: [...CONNECT_FOUR_ACTIONS, establishConnectFourBotPosition],
  readRecord: readConnectFourRecord,
  cueExamples: sameCuesEveryMove(
    CONNECT_FOUR_PLAYABLE.fixtures.firstSideVictory,
    ['drop', 'land']
  ),
});
