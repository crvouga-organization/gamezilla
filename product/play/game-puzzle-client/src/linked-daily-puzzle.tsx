import { createSteadyEffect } from '@platform/clock-client/steady';
import { dailyDayOf } from '@platform/turn-game-shared/daily-puzzles';
import {
  useLocalSearchParams,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import {
  dailyNumberOfParam,
  LINKED_DAILY_PARAM,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, untrack } from 'solid-js';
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

/** Opens the linked day once its puzzle is here, then forgets the link. */
export function LinkedDailyPuzzle(props: {
  readonly day: number | null;
}): JSX.Element {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const player = useContentPlay();
  const pathname = usePathname();
  const router = useRouter();
  const rules = useDailyRules(() => props.day !== null);
  const pick = createMemo(() => {
    const day = props.day;
    if (day === null || data.isLoading() || rules.status() !== 'ready')
      return null;
    return puzzlePackDailyPick(data.content(), game.id, game.content, day);
  });
  createSteadyEffect(pick, (linked) => {
    if (linked === null) return;
    untrack(() => {
      player.play(linked.puzzle.id, linked.pack.id, dailyTriesFrom(linked.day));
      router.replace(pathname());
    });
  });
  return null;
}
