import type {
  GameNoticeText,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import { scheduledReplies } from '@product/game-analysis-shared/scheduled-bots';
import { defineGame } from '@product/game-session-shared/game-definition';
import { decodeQuoridor } from './quoridor';
import { quoridorSearch } from './quoridor-analysis';
import {
  quoridorBots,
  quoridorFourRules,
  quoridorHillRules,
  quoridorRecord,
  quoridorRules,
} from './quoridor-rules';

export function quoridorSideLabel(side: GameSide, fourPlayer = false): string {
  if (side === 'white') return 'South circle';
  if (side === 'black') return fourPlayer ? 'West diamond' : 'North diamond';
  return side === 'red' ? 'North triangle' : 'East square';
}

function notices(fourPlayer: boolean) {
  return {
    side: (side: GameSide) => quoridorSideLabel(side, fourPlayer),
    timeoutDraw: (side: GameSide) =>
      `${quoridorSideLabel(side, fourPlayer)} ran out of time. The game is a draw.`,
    ending: (reason: string) =>
      reason === 'hill reached'
        ? 'The central hill was reached.'
        : reason === 'opposite edge reached'
          ? 'The opposite home edge was reached.'
          : reason === 'opposite row reached'
            ? 'The opposite home row was reached.'
            : undefined,
  } satisfies GameNoticeText;
}

function historyPositionKey(position: string) {
  const game = decodeQuoridor(position);
  return JSON.stringify([
    game.mode,
    game.size,
    game.startingWalls,
    game.turn,
    game.pawns,
    game.remaining,
    [...game.walls].sort(),
    game.winner,
  ]);
}

function definition(rules: typeof quoridorRules, fourPlayer: boolean) {
  return defineGame({
    rules,
    capabilities: {
      'vs-human': { localPlayers: true },
      'vs-bot': { bots: scheduledReplies(quoridorBots, quoridorSearch.reply) },
      matchmaking: {
        clockChoices: true as const,
        namespace: `${rules.id}/`,
        notice: notices(fourPlayer),
      },
      history: { record: quoridorRecord, positionKey: historyPositionKey },
    },
    turnAutomation: {
      choose: (position, random, _hand, strength = 'medium') =>
        quoridorBots.choose(position, strength, random, null),
      async perform(ui, board, action) {
        if (action.length === 3) {
          const coordinates = ui.get(`${board}-coordinates`);
          if (await coordinates.isVisible()) await coordinates.key('enter');
          const mode = ui.get(`${board}-mode-${action[2]}`);
          await mode.wait('enabled');
          await mode.key('enter');
        }
        const target = ui.get(`${board}-action-${action}`);
        await target.wait('enabled');
        await target.key('enter');
        if (action.length === 3) {
          const commit = ui.get(`${board}-wall-commit`);
          await commit.wait('enabled');
          await commit.key('enter');
        }
      },
    },
  });
}

export const quoridorGameShared = definition(quoridorRules, false);
export const quoridorFourGameShared = definition(quoridorFourRules, true);
export const quoridorHillGameShared = definition(quoridorHillRules, true);
