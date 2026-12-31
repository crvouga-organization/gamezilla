import type {
  GameNoticeText,
  GameRecordMetadata,
} from '@platform/turn-game-shared/game-rules';
import { defineGame } from '@product/game-session-shared/game-definition';
import { battleshipAutomation } from './battleship-automation';
import { fleetArt, PRESETS } from './battleship-board';
import { battleshipBots } from './battleship-bot';
import { decodeBattleshipPosition } from './battleship-position';
import { battleshipRules } from './battleship-rules';
import { BATTLESHIP_REASON, roundLabel } from './shot-codec';

const side: GameNoticeText['side'] = (of) =>
  of === 'white' ? 'Blue fleet' : 'Red fleet';
export const battleshipNoticeText = {
  timeoutDraw: (flagged) =>
    `${side(flagged)} ran out of time, but the other side cannot win.`,
  side,
  ending: (reason) =>
    reason === BATTLESHIP_REASON ? 'Sank the whole fleet.' : undefined,
} satisfies GameNoticeText;

export function battleshipRecord(
  position: string,
  _history: string,
  metadata: GameRecordMetadata
): string {
  const { actions, mode } = decodeBattleshipPosition(position);
  return JSON.stringify({
    game: 'battleship',
    ruleset: mode?.includes('!')
      ? mode + '-v4'
      : mode
        ? `${mode}-10x10-v2`
        : 'classic-10x10-v1',
    metadata,
    position: position.split('~', 1)[0],
    shots: actions.map(roundLabel),
  });
}

export const battleshipGameShared = defineGame({
  rules: battleshipRules,
  capabilities: {
    'vs-human': {},
    'vs-bot': { bots: battleshipBots },
    matchmaking: {
      clockChoices: true as const,
      namespace: 'battleship/',
      presets: [
        {
          id: 'quick/3+2',
          name: 'Quick 8×8',
          art: fleetArt(PRESETS.quick),
          position: 'bs:4:8.432!classic:',
        },
        {
          id: 'salvo/5+3',
          name: 'Salvo 10×10',
          art: fleetArt(PRESETS.classic),
          position: 'bs:3:salvo:',
        },
        {
          id: 'russian/10+5',
          name: 'Russian 10×10',
          art: fleetArt(PRESETS.russian),
          position: 'bs:4:10.4332221111!notouch:',
        },
        {
          id: 'armada/15+10',
          name: 'Armada 12×12',
          art: fleetArt(PRESETS.armada),
          position: 'bs:4:12.543322211!classic:',
        },
      ],
      notice: battleshipNoticeText,
    },
    history: { record: battleshipRecord },
  },
  turnAutomation: battleshipAutomation,
});
