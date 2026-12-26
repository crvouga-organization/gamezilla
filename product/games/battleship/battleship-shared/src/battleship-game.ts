import { defineGame } from '@product/game-session-shared/game-definition';
import { battleshipAutomation } from './battleship-automation';
import { fleetArt, PRESETS } from './battleship-board';
import { battleshipBots } from './battleship-bot';
import { battleshipNoticeText } from './battleship-notice-text';
import { battleshipRecord } from './battleship-record';
import { battleshipRules } from './battleship-rules';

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
