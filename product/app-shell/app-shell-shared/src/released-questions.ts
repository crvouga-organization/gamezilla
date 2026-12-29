import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import { GAME_DEFINITIONS } from '@product/game-plugins-shared/game-plugins';
import { releasedPuzzleQuestions } from '@product/puzzle-import-shared/puzzle-questions';
import { SETTINGS_QUESTION } from './public-questions';

export const RELEASED_QUESTIONS: readonly ReleasedQuestion[] = [
  SETTINGS_QUESTION,
  ...releasedPuzzleQuestions(GAME_DEFINITIONS),
];
