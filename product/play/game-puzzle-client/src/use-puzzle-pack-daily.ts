import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { changeDestination } from '@platform/ui-semantic-client/semantic-action';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { dailyPuzzleArchivePath } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { dailyStanding } from '@product/game-puzzle-daily-shared/daily-results';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { PuzzlePackDailyActions } from './puzzle-pack-practice-choices';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useDailyShare } from './use-daily-share';

export function usePuzzlePackDaily(): PuzzlePackDailyActions {
  const game = useContentGame();
  const router = useRouter();
  const results = useDailyResults();
  const today = useUtcToday();
  const share = useDailyShare();
  const { status, refreshQueries } = useSyncEngine();
  return {
    source: { status, refreshQueries },
    standing: (day) =>
      dailyStanding(results.rows(), game.id, day, today() ?? day),
    share: (standing) => share({ id: game.id, title: game.title }, standing),
    openArchive: () =>
      changeDestination(router, { visit: dailyPuzzleArchivePath(game.id) }),
  };
}
