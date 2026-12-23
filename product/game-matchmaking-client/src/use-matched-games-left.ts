import { useUnlock } from '@product/permissions-client/unlock';
import { unlockCtaLabel } from '@product/permissions-client/unlock-copy';
import { unlockCtaRoute } from '@product/permissions-client/unlock-run';
import { useCanEarnMatchedGames } from '@product/permissions-client/use-can';
import type { MatchedGamesLeft } from '@product/permissions-shared/matched-game-allowance';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { MatchedGamesLeftView } from './matchmaking-home-view';

export function useMatchedGamesLeft(
  left: () => MatchedGamesLeft | null
): () => MatchedGamesLeftView | undefined {
  const hasFreeAccount = useCanEarnMatchedGames();
  const unlock = useUnlock();
  const router = useRouter();
  return () => {
    const shown = left();
    if (shown === null) return undefined;
    const plans = hasFreeAccount() ? unlockCtaRoute('billing') : undefined;
    const label =
      plans === undefined
        ? unlock.label(shown.unlock)
        : unlockCtaLabel('billing');
    const onPress = () =>
      plans === undefined ? unlock.run(shown.unlock) : router.push(plans);
    return {
      left: shown.left,
      action: label === undefined ? undefined : { label, onPress },
    };
  };
}
