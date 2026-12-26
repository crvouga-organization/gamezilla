import { scheduledReplies } from '@product/game-analysis-shared/scheduled-bots';
import { defineGame } from '@product/game-session-shared/game-definition';
import { decodeConnectFour } from './connect-four';
import { connectFourSearch } from './connect-four-analysis';
import { connectFourAutomation } from './connect-four-automation';
import { connectFourNoticeText } from './connect-four-notice-text';
import {
  connectFourBots,
  connectFourRecord,
  connectFourRules,
} from './connect-four-rules';

export const connectFourGameShared = defineGame({
  rules: connectFourRules,
  capabilities: {
    'vs-human': { localPlayers: true },
    'vs-bot': {
      bots: scheduledReplies(connectFourBots, connectFourSearch.reply),
    },
    matchmaking: {
      clockChoices: true as const,
      namespace: 'connect-four/',
      notice: connectFourNoticeText,
    },
    history: {
      record: connectFourRecord,
      positionKey(position: string) {
        const game = decodeConnectFour(position);
        return JSON.stringify([
          game.config,
          game.turn,
          game.board,
          game.round,
          game.roundMoves,
          game.scores,
          game.result,
        ]);
      },
    },
  },
  turnAutomation: connectFourAutomation,
});
