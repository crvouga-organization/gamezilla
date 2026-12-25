import { dailyPuzzleDaysPath } from '@libs/game-puzzle-daily-shared-ts/daily-puzzle-link';
import { dailyStanding } from '@libs/game-puzzle-daily-shared-ts/daily-results';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { changeDestination } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { LibraryDaily } from './content-daily-challenge';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useDailyShare } from './use-daily-share';

export function useLibraryDaily(): LibraryDaily {
  const game = useContentGame();
  const router = useRouter();
  const results = useDailyResults();
  const today = useUtcToday();
  const share = useDailyShare();
  return {
    standing: (day) =>
      dailyStanding(results.rows(), game.id, day, today() ?? day),
    share: (standing) => share({ id: game.id, title: game.title }, standing),
    openDays: () =>
      changeDestination(router, { visit: dailyPuzzleDaysPath(game.id) }),
  };
}
