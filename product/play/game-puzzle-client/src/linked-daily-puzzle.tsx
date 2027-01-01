import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  dailyDayOf,
  dailyNumberOf,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  useLocalSearchParams,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Activity } from '@platform/ui-semantic-client/semantic-session';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import {
  dailyNumberOfParam,
  dailyPuzzleArchivePath,
  LINKED_DAILY_PARAM,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import { useDailyArchive } from './daily-archive-visit';
import {
  DailyPuzzleProblem,
  useDailyPuzzleLoading,
} from './daily-puzzle-loading';
import { dailyTriesFrom, puzzlePackDailyPick } from './puzzle-pack-daily';
import { useContentPlay } from './use-content-play';
import { useDailyRules } from './use-daily-rules';

export function useLinkedDailyDay(): Accessor<number | null> {
  const params = useLocalSearchParams<{ daily?: string | undefined }>();
  return createMemo(() => {
    const number = dailyNumberOfParam(params()[LINKED_DAILY_PARAM]);
    return number === null ? null : dailyDayOf(number);
  });
}

function useLinkedDailyOpening(linkedDay: Accessor<number | null>) {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const player = useContentPlay();
  const pathname = usePathname();
  const router = useRouter();
  const rules = useDailyRules(() => linkedDay() !== null);
  const pick = createMemo(() => {
    const day = linkedDay();
    if (day === null || data.isLoading() || rules.status() !== 'ready')
      return null;
    return puzzlePackDailyPick(data.content(), game.id, game.content, day);
  });
  const loading = useDailyPuzzleLoading(
    useSyncEngine(),
    () => (pick() === null ? linkedDay() : null),
    () => data.isLoading() || data.isFetching() || rules.status() === 'loading'
  );
  const [requested, setRequested] = createSignal(false);
  createSteadyEffect(
    () => (!requested() && player.allowed() ? pick() : null),
    (linked) => {
      if (linked === null) return;
      setRequested(true);
      untrack(() =>
        player.play(
          linked.puzzle.id,
          linked.pack.id,
          dailyTriesFrom(linked.day)
        )
      );
    }
  );
  createSteadyEffect(
    () =>
      requested() && player.starting() === null && player.failure() === null,
    (opened) => {
      if (opened) untrack(() => router.replace(pathname()));
    }
  );
  const issue = () => {
    if (player.failure() !== null || rules.status() === 'failed')
      return 'failed';
    if (!player.allowed()) return 'unavailable';
    return loading.issue();
  };
  const retry = () => {
    if (player.failure() !== null) return player.retry();
    if (rules.status() !== 'ready') rules.retry();
    loading.retry();
  };
  const visit = useDailyArchive();
  const archive = () => {
    if (!visit?.back(game.id)) router.replace(dailyPuzzleArchivePath(game.id));
  };
  return { issue, retry, archive };
}

/** Keep the linked day selected until its own attempt has opened. */
export function LinkedDailyPuzzle(props: {
  readonly day: number | null;
}): JSX.Element {
  const { t } = useLingui();
  const opening = useLinkedDailyOpening(() => props.day);
  return (
    <Activity
      purpose="records"
      route="puzzle-pack-daily-link"
      title={
        props.day === null
          ? t`Daily Puzzle`
          : t`Daily Puzzle No. ${dailyNumberOf(props.day)}`
      }
    >
      <Show
        when={opening.issue()}
        keyed
        fallback={<Loading scope="page" caption={t`Opening puzzle…`} />}
      >
        {(problem) => (
          <DailyPuzzleProblem
            issue={problem}
            onRetry={opening.retry}
            onArchive={opening.archive}
          />
        )}
      </Show>
    </Activity>
  );
}
