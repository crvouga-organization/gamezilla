import type { DailyPuzzleGame } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import type { JSX } from '@solidjs/web';
import { createComponent } from 'solid-js';
import { DailyPuzzleArchiveScreen } from './daily-puzzle-archive-screen';
import { DailyPuzzleLinkScreen } from './daily-puzzle-link-screen';
import { DailyPuzzlesScreen } from './daily-puzzles-screen';

export type DailyPuzzleScreen = 'today' | 'archive' | 'day';

export function dailyPuzzleScreens(
  games: readonly DailyPuzzleGame[]
): Readonly<Record<DailyPuzzleScreen, () => JSX.Element>> {
  return {
    today: () => createComponent(DailyPuzzlesScreen, { games }),
    archive: () => createComponent(DailyPuzzleArchiveScreen, { games }),
    day: () => createComponent(DailyPuzzleLinkScreen, { games }),
  };
}
