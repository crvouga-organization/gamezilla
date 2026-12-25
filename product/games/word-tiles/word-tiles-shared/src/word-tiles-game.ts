import type { GameNoticeText } from '@platform/turn-game-shared/game-rules';
import { defineGame } from '@product/game-session-shared/game-definition';
import { wordTilesAutomation } from './word-tiles-automation';
import { wordTilesDaily } from './word-tiles-daily';
import { wordTilesPuzzleContent } from './word-tiles-puzzle';
import { THREE_RACK_RELAY_PACK } from './word-tiles-relay-starter';
import {
  prepareWordTiles,
  WORD_TILES_REASONS,
  WORD_TILES_RULES,
  wordTilesRecord,
  wordTilesSideLabel,
} from './word-tiles-rules';
import { scheduledWordTilesBots } from './word-tiles-scheduled';
import { WORD_TILES_STARTER } from './word-tiles-starter';

function definition(seats: keyof typeof WORD_TILES_RULES) {
  const rules = WORD_TILES_RULES[seats];
  return {
    rules,
    capabilities: {
      'vs-human': {},
      'vs-bot': { bots: scheduledWordTilesBots },
      matchmaking: {
        namespace: `${rules.id}/`,
        clockChoices: true as const,
        notice: NOTICE,
      },
      history: { record: wordTilesRecord },
    },
    turnAutomation: wordTilesAutomation,
  };
}

const NOTICE = {
  side: wordTilesSideLabel,
  timeoutDraw: (side) =>
    `${wordTilesSideLabel(side)} ran out of time. The game is a draw.`,
  ending: (reason) =>
    reason === WORD_TILES_REASONS.out
      ? 'A player used their last tile with the bag empty.'
      : reason === WORD_TILES_REASONS.scoreless
        ? 'Six turns in a row scored nothing.'
        : undefined,
} satisfies GameNoticeText & {
  readonly timeoutDraw: NonNullable<GameNoticeText['timeoutDraw']>;
};

export const wordTilesGameShared = defineGame({
  ...definition(2),
  puzzleContent: {
    ...wordTilesPuzzleContent,
    prepare: prepareWordTiles,
    daily: wordTilesDaily,
    starter: WORD_TILES_STARTER,
    starterPacks: [THREE_RACK_RELAY_PACK],
  },
});
export const wordTiles3GameShared = defineGame(definition(3));
export const wordTiles4GameShared = defineGame(definition(4));
