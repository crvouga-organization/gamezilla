import { puzzleDailyResultsOwned } from '@product/game-puzzle-daily-shared/daily-results-query';
import {
  puzzleContentAttemptsOwned,
  puzzleContentCompletionsOwned,
  puzzleContentPackProgress,
  puzzleContentPositionsOwned,
} from './attempt-query';
import {
  puzzleContentDraftCopies,
  puzzleContentEditions,
  puzzleContentPackItems,
} from './content-detail-queries';
import { puzzleContentDocumentsById } from './content-document-query';
import {
  puzzleContentBuiltInPacks,
  puzzleContentOwned,
  puzzleContentPublished,
} from './content-queries';

export const CONTENT_QUERIES = [
  puzzleContentOwned,
  puzzleContentPublished,
  puzzleContentBuiltInPacks,
  puzzleContentDraftCopies,
  puzzleContentEditions,
  puzzleContentPackItems,
  puzzleContentAttemptsOwned,
  puzzleContentPositionsOwned,
  puzzleContentCompletionsOwned,
  puzzleContentPackProgress,
  puzzleContentDocumentsById,
  puzzleDailyResultsOwned,
] as const;
