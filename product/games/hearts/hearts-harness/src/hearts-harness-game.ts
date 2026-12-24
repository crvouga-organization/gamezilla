import type { HarnessGame } from '@product/game-session-harness/harness-game';
import { assertHarnessGame } from '@product/game-session-harness/harness-game';
import { heartsGameClient } from '@product/hearts-client/hearts-game-client';
import { HEARTS_ACTIONS } from './hearts-actions';
import { heartsCueExamples } from './hearts-cue-examples';
import { HEARTS_PLAYABLE } from './hearts-playable';
import { readHeartsRecord } from './hearts-record-reading';

export const HEARTS_HARNESS_GAME: HarnessGame = assertHarnessGame({
  ...HEARTS_PLAYABLE,
  client: heartsGameClient,
  readRecord: readHeartsRecord,
  configurationChoices: ['single', 'spot'],
  actions: HEARTS_ACTIONS,
  cueExamples: heartsCueExamples(),
});
