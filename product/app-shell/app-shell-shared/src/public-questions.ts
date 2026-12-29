import type { ReleasedQuestion } from '@platform/sync-engine-results-shared/released-answers';
import type { GameWithPacks } from '@product/game-plugins-shared/game-puzzle-packs';
import { publishedContentQuestion } from '@product/puzzle-import-shared/puzzle-questions';
import type { APP_QUERIES } from './app-queries';

const HAS_PUZZLE_PACKS: Readonly<Record<GameWithPacks, true>> = {
  numberlink: true,
  sokoban: true,
  'word-tiles': true,
};
const SETTINGS_NAME: keyof typeof APP_QUERIES = 'clientConfig';

export const COMMUNITY_PUZZLE_QUESTIONS: readonly ReleasedQuestion[] =
  Object.keys(HAS_PUZZLE_PACKS).map((gameId) =>
    publishedContentQuestion(gameId)
  );

export const SETTINGS_QUESTION: ReleasedQuestion = {
  name: SETTINGS_NAME,
  params: {},
};

export const PUBLIC_QUESTIONS: readonly ReleasedQuestion[] = [
  ...COMMUNITY_PUZZLE_QUESTIONS,
  SETTINGS_QUESTION,
];
