import {
  dailyDayOf,
  dailyPuzzleIdOf,
} from '@platform/turn-game-shared/daily-puzzles';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import type { DailyPuzzleGame } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import { dailyNumberOfParam } from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { PuzzleLinkOpener, PuzzleLinkOutcome } from './puzzle-link-screen';
import {
  PuzzleLinkScreenView,
  type PuzzleLinkStatus,
} from './puzzle-link-screen-view';
import { useUtcToday } from './use-daily-results';
import { usePrepareGames } from './use-prepare-games';
import { usePuzzlePackDailyOpening } from './use-puzzle-pack-daily-opening';

export type LinkedDaily = {
  readonly game: DailyPuzzleGame;
  readonly number: number;
  readonly puzzleId: string;
};

type DailyRefusal = {
  readonly kind: 'opening' | 'unavailable' | 'upcoming';
};

export function linkedDaily(
  games: readonly DailyPuzzleGame[],
  params: { readonly gameId?: string; readonly number?: string },
  today: number | null
): LinkedDaily | DailyRefusal {
  const game = games.find((entry) => entry.id === params.gameId);
  const number = dailyNumberOfParam(params.number);
  if (game === undefined || number === null) return { kind: 'unavailable' };
  if (today === null) return { kind: 'opening' };
  const day = dailyDayOf(number);
  if (day > today) return { kind: 'upcoming' };
  const puzzleId = dailyPuzzleIdOf(game.daily, day);
  return puzzleId === null
    ? { kind: 'unavailable' }
    : { game, number, puzzleId };
}

const noop = (): void => {};

function PuzzlePackDailyOpener(props: {
  readonly gameId: string;
  readonly number: number;
}): JSX.Element {
  const opening = untrack(() =>
    usePuzzlePackDailyOpening(props.gameId, props.number)
  );
  return <PuzzleLinkOutcome opening={opening.opening} retry={opening.retry} />;
}

/** `/daily/:gameId/:number`: one day's puzzle, on this person's own board. */
export function DailyPuzzleLinkScreen(props: {
  readonly games: readonly DailyPuzzleGame[];
}): JSX.Element {
  usePrepareGames();
  const params = useLocalSearchParams<{
    gameId?: string;
    number?: string;
  }>();
  const today = useUtcToday();
  const router = useRouter();
  const linked = createMemo(() => linkedDaily(props.games, params(), today()));
  const refused = (): PuzzleLinkStatus => {
    const current = linked();
    return 'kind' in current ? current.kind : 'opening';
  };
  const target = createMemo<LinkedDaily | null>(
    () => {
      const current = linked();
      return 'kind' in current ? null : current;
    },
    {
      equals: (a, b) =>
        a?.game.id === b?.game.id &&
        a?.puzzleId === b?.puzzleId &&
        a?.number === b?.number,
    }
  );
  return (
    <Show
      when={target()}
      keyed
      fallback={
        <PuzzleLinkScreenView
          status={refused()}
          onRetry={noop}
          onGoHome={() => router.replace('/')}
        />
      }
    >
      {({ game, number, puzzleId }) =>
        game.source === 'puzzle-feed' ? (
          <PuzzleLinkOpener
            puzzleId={() => puzzleId}
            gameId={game.id}
            dailyNumber={number}
          />
        ) : (
          <PuzzlePackDailyOpener gameId={game.id} number={number} />
        )
      }
    </Show>
  );
}
