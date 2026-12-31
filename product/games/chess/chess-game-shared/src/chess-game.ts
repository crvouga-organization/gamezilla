import { createTurnGames } from '@platform/turn-game-shared/game-rules';
import { chessHistoryCodecAdapter } from '@product/chess-history-shared/chess-history-codec-adapter';
import { chessNoticeText } from '@product/chess-match-shared/chess-notice-text';
import { chessReply } from '@product/chess-match-shared/chess-reply';
import {
  chessBots,
  chessGameRecord,
  chessRules,
} from '@product/chess-match-shared/chess-rules';
import { chessPuzzles } from '@product/chess-puzzle-shared/chess-puzzles';
import { isChess960 } from '@product/chess-rules-shared/chess960-position';
import { scheduledReplies } from '@product/game-analysis-shared/scheduled-bots';
import { defineGame } from '@product/game-session-shared/game-definition';
import { chessAutomation } from './chess-automation';

export {
  capturedPiecesText,
  chessPositionDraw,
  chessRulesOf,
  chessSideInCheck,
  materialAdvantageLabel,
  materialBalance,
} from '@product/chess-match-shared/chess-rules';

export const chessGameShared = defineGame({
  rules: chessRules,
  unprefixedNamespace: true,
  capabilities: {
    'vs-human': { localPlayers: true },
    'vs-bot': { bots: scheduledReplies(chessBots, chessReply) },
    matchmaking: {
      clockChoices: true as const,
      customIncrement: true as const,
      namespace: '',
      notice: chessNoticeText,
    },
    history: {
      record: chessGameRecord,
      positionKey(position: string) {
        const fields = position.split(' ');
        const shown = fields.slice(0, 4).join(' ');
        if (isChess960(position)) return `${shown} Chess960`;
        return fields.length === 6 ? shown : undefined;
      },
    },
    puzzles: chessPuzzles,
  },
  turnAutomation: chessAutomation,
});

export const chessTurnGame = chessGameShared.turnGame;

export const CHESS_TURN_GAMES = createTurnGames([chessTurnGame]);

export function loadChessHistoryCodec() {
  return Promise.resolve(chessHistoryCodecAdapter);
}
