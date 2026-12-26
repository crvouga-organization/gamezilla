import { useMyId } from '@product/auth-client/use-current-user';
import { resolveEffectivePuzzleRating } from '@product/game-puzzle-shared/puzzle-feed-config';
import { useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import { Handles } from '@product/test-ids-shared/handles';
import { type Accessor, createMemo } from 'solid-js';
import { usePuzzleFeedState } from './puzzle-feed-context';
import { usePuzzleGame } from './puzzle-feed-game-context';
import type {
  PuzzleFeedSettingsModel,
  PuzzleFeedSettingsStatus,
} from './puzzle-feed-play-screen-model';
import { usePuzzleFeedConfig } from './use-puzzle-feed-config';
import { usePuzzleFeedPoolStats } from './use-puzzle-feed-pool-stats';
import { usePuzzleProfileRatings } from './use-puzzle-profile-ratings';

export function usePuzzleFeedSettings(): Accessor<PuzzleFeedSettingsModel> {
  const myId = useMyId();
  const { profileRating, isLoading: profileLoading } =
    usePuzzleProfileRatings(myId);
  const [saved, setSaved] = usePuzzleFeedConfig();
  const feed = usePuzzleFeedState();
  const { client } = usePuzzleGame();
  const customize = useDecision(PERMISSION.puzzlesCustomizeFeed);
  const denial = useDeniedView({
    get decision() {
      return customize();
    },
    testId: Handles.puzzleFeedLocked,
  });
  const pool = usePuzzleFeedPoolStats(saved);
  const poolSettled = createMemo<boolean>(
    (was) => was === true || !pool.isLoading()
  );
  const status = (): PuzzleFeedSettingsStatus => {
    if (!customize().allowed) return 'locked';
    return feed.configReady() && !profileLoading() && poolSettled()
      ? 'ready'
      : 'loading';
  };
  return createMemo<PuzzleFeedSettingsModel>(() => ({
    status: status(),
    denial: denial(),
    config: saved(),
    target: resolveEffectivePuzzleRating({
      config: saved(),
      profileRating: profileRating(),
    }),
    profileRating: profileRating(),
    matched: pool.matched(),
    total: pool.total(),
    themes: client.themes ?? null,
    onChange: (patch) => setSaved((before) => ({ ...before, ...patch })),
  }));
}
