import type { DailyGame } from '@libs/game-puzzle-shared-ts/daily-games';
import { dailyNumberOfParam } from '@libs/game-puzzle-shared-ts/puzzle-link';
import {
  dailyDayOf,
  dailyPuzzleIdOf,
} from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { useLocalSearchParams } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import { PuzzleLinkOpener, PuzzleLinkOutcome } from './puzzle-link-screen';
import { useDailyPackOpening } from './use-daily-pack-opening';
import { useUtcToday } from './use-daily-results';
import type { PuzzleLinkOpening } from './use-puzzle-link-opening';

export type LinkedDaily = {
  readonly game: DailyGame;
  readonly number: number;
  readonly puzzleId: string;
};

export function linkedDaily(
  games: readonly DailyGame[],
  params: { readonly gameId?: string; readonly number?: string },
  today: number | null
): LinkedDaily | PuzzleLinkOpening {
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

function DailyPackOpener(props: {
  readonly gameId: string;
  readonly number: number;
}): JSX.Element {
  const opening = untrack(() =>
    useDailyPackOpening(props.gameId, props.number)
  );
  return <PuzzleLinkOutcome opening={opening.opening} retry={opening.retry} />;
}

/** `/daily/:gameId/:number`: one day's puzzle, on this person's own board. */
export function DailyPuzzleLinkScreen(props: {
  readonly games: readonly DailyGame[];
}): JSX.Element {
  const params = useLocalSearchParams<{
    gameId?: string;
    number?: string;
  }>();
  const today = useUtcToday();
  const linked = createMemo(() => linkedDaily(props.games, params(), today()));
  const refused = (): PuzzleLinkOpening => {
    const current = linked();
    return 'kind' in current ? current : { kind: 'opening' };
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
      fallback={<PuzzleLinkOutcome opening={refused} retry={noop} />}
    >
      {({ game, number, puzzleId }) =>
        game.source === 'catalogue' ? (
          <PuzzleLinkOpener puzzleId={() => puzzleId} gameId={game.id} />
        ) : (
          <DailyPackOpener gameId={game.id} number={number} />
        )
      }
    </Show>
  );
}
