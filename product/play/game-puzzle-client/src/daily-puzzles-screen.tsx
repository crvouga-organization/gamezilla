import { dailyPuzzleIdOf } from '@platform/turn-game-shared/daily-puzzles';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import type { DailyPuzzleGame } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import {
  dailyStanding,
  dailyStreak,
  NO_DAILY_STREAK,
} from '@product/game-puzzle-daily-shared/daily-results';
import type { JSX } from '@solidjs/web';
import { createMemo } from 'solid-js';
import {
  type DailyPuzzleGameToday,
  DailyPuzzlesScreenView,
} from './daily-puzzles-screen-view';
import { dailyScoreText, daysInARow } from './daily-result-text';
import { useDailyResults, useUtcToday } from './use-daily-results';
import { useGameTitle } from './use-game-title';
import { usePrepareGames } from './use-prepare-games';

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
  readonly games: readonly DailyPuzzleGame[];
}): JSX.Element {
  usePrepareGames();
  const { results, today, streak } = useOverallStreak();
  const title = useGameTitle();
  const router = useRouter();
  const games = createMemo((): readonly DailyPuzzleGameToday[] => {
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
