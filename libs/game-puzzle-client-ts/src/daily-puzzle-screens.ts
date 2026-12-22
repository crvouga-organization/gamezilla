import {
  dailyGamesOf,
  type OfferedGame,
} from '@libs/game-puzzle-daily-shared-ts/daily-games';
import type { JSX } from '@solidjs/web';
import { createComponent } from 'solid-js';
import { DailyPuzzleDaysScreen } from './daily-puzzle-days-screen';
import { DailyPuzzleLinkScreen } from './daily-puzzle-link-screen';
import { DailyPuzzlesScreen } from './daily-puzzles-screen';

export type DailyScreen = 'today' | 'days' | 'day';

/** The three `/daily` screens over the games this app offers. */
export function dailyPuzzleScreens(
  offered: readonly OfferedGame[]
): Readonly<Record<DailyScreen, () => JSX.Element>> {
  const games = dailyGamesOf(offered);
  return {
    today: () => createComponent(DailyPuzzlesScreen, { games }),
    days: () => createComponent(DailyPuzzleDaysScreen, { games }),
    day: () => createComponent(DailyPuzzleLinkScreen, { games }),
  };
}
