import { dailyPuzzlePath } from '@libs/game-puzzle-daily-shared-ts/daily-puzzle-link';
import type { DailyStanding } from '@libs/game-puzzle-daily-shared-ts/daily-results';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { dailyShareText } from './daily-result-text';
import { useShareOut } from './use-share-out';

export type ShareDailyResult = (
  game: { readonly id: string; readonly title: string },
  standing: DailyStanding
) => void;

export function useDailyShare(): ShareDailyResult {
  const { t } = useLingui();
  const shareOut = useShareOut();
  return (game, standing) =>
    shareOut({
      path: dailyPuzzlePath(game.id, standing.number),
      text: dailyShareText(game.title, standing),
      copied: t`Result copied`,
      notShared: t`Couldn't share the result`,
      notCopied: t`Couldn't copy the result`,
    });
}
