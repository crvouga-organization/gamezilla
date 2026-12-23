import type { DailyGame } from '@libs/game-puzzle-daily-shared-ts/daily-games';
import {
  dailyStanding,
  dailyStreak,
  NO_DAILY_STREAK,
} from '@libs/game-puzzle-daily-shared-ts/daily-results';
import { dailyPuzzleIdOf } from '@pkgs/turn-game-shared-ts/daily-puzzles';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  type DailyGameToday,
  DailyPuzzlesEntryView,
  DailyPuzzlesScreenView,
} from './daily-puzzles-screen-view';
import { dailyScoreText, daysInARow } from './daily-result-text';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useGameTitle } from './use-game-title';

function useOverallStreak() {
  const results = useDailyResults();
  const today = useUtcToday();
  const streak = createMemo(() => {
    const day = today();
    return day === null ? NO_DAILY_STREAK : dailyStreak(results.rows(), day);
  });
  return { results, today, streak };
}

/** `/daily`: today's puzzle in every game that has one. */
export function DailyPuzzlesScreen(props: {
  readonly games: readonly DailyGame[];
}): JSX.Element {
  const { results, today, streak } = useOverallStreak();
  const title = useGameTitle();
  const router = useRouter();
  const games = createMemo((): readonly DailyGameToday[] => {
    const day = today();
    if (day === null) return [];
    return props.games.flatMap((game) => {
      if (dailyPuzzleIdOf(game.daily, day) === null) return [];
      const standing = dailyStanding(results.rows(), game.id, day, day);
      return [
        {
          id: game.id,
          title: title(game.id),
          number: standing.number,
          status: dailyScoreText(standing.score),
          solved: standing.game.today,
          run:
            standing.game.current > 0
              ? daysInARow(standing.game.current)
              : null,
        },
      ];
    });
  });
  return (
    <DailyPuzzlesScreenView
      games={games()}
      streak={streak()}
      ready={results.ready() && today() !== null}
      navigate={router.push}
    />
  );
}

/**
 * Ready to place in any list of rows, such as the home screen: opens the daily
 * puzzles and says how many days in a row are at stake.
 */
export function DailyPuzzlesEntry(): JSX.Element {
  const { streak } = useOverallStreak();
  const router = useRouter();
  return <DailyPuzzlesEntryView streak={streak()} navigate={router.push} />;
}
