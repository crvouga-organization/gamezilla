import {
  dailyNumberOfParam,
  LINKED_DAILY_PARAM,
} from '@libs/game-puzzle-daily-shared-ts/daily-puzzle-link';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { dailyDayOf } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import {
  useLocalSearchParams,
  usePathname,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { type Accessor, createEffect, createMemo, untrack } from 'solid-js';
import { dailyPackPuzzle, dailyTriesFrom } from './content-daily-puzzle';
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
  const data = useContentLibraryState();
  const player = useContentPlay();
  const pathname = usePathname();
  const router = useRouter();
  const rules = useDailyRules(() => props.day !== null);
  const pick = createMemo(() => {
    const day = props.day;
    if (day === null || data.isLoading() || rules.status() !== 'ready')
      return null;
    return dailyPackPuzzle(data.content(), game.id, game.content, day);
  });
  createEffect(pick, (linked) => {
    if (linked === null) return;
    untrack(() => {
      player.play(linked.puzzle.id, linked.pack.id, dailyTriesFrom(linked.day));
      router.replace(pathname());
    });
  });
  return null;
}
