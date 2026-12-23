import { useUnlock } from '@libs/permissions-client-ts/unlock';
import { unlockCtaLabel } from '@libs/permissions-client-ts/unlock-copy';
import { unlockCtaRoute } from '@libs/permissions-client-ts/unlock-run';
import { useCanEarnMatchedGames } from '@libs/permissions-client-ts/use-can';
import type { MatchedGamesLeft } from '@libs/permissions-shared-ts/matched-game-allowance';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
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
