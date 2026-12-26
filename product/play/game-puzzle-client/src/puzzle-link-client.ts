import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { defineSubClient } from '@product/app-module-client/client';
import type { OfferedGame } from '@product/game-puzzle-daily-shared/daily-puzzle-games';
import {
  DAILY_PUZZLE_ARCHIVE_ROUTE,
  DAILY_PUZZLE_ROUTE,
  DAILY_PUZZLES_PATH,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { PUZZLE_LINK_ROUTE } from '@product/game-puzzle-shared/puzzle-link';
import { createComponent } from 'solid-js';
import type { DailyPuzzleScreen } from './daily-puzzle-screens';

const PUZZLE_LINK_SCREEN = deferredModule(() => import('./puzzle-link-screen'));
const DAILY_SCREENS = deferredModule(() => import('./daily-puzzle-screens'));

export type PuzzleLinkGames = {
  readonly turnGames: () => Promise<TurnGames>;
  readonly games: () => Promise<readonly OfferedGame[]>;
};

export function createPuzzleLinkClient(source: PuzzleLinkGames) {
  const daily = (screen: DailyPuzzleScreen) =>
    deferredComponent(async () => {
      const [loaded, games] = await Promise.all([
        DAILY_SCREENS.load(),
        source.games(),
      ]);
      return { default: loaded.dailyPuzzleScreens(games)[screen] };
    });
  const Screen = deferredComponent(async () => {
    const [loaded, turnGames] = await Promise.all([
      PUZZLE_LINK_SCREEN.load(),
      source.turnGames(),
    ]);
    return {
      default: () => createComponent(loaded.PuzzleLinkScreen, { turnGames }),
    };
  });
  const DailyPuzzlesScreen = daily('today');
  const DailyPuzzleArchiveScreen = daily('archive');
  const DailyPuzzleLinkScreen = daily('day');
  return defineSubClient({
    name: 'puzzle-link',
    routes: [
      { path: PUZZLE_LINK_ROUTE, component: Screen },
      { path: DAILY_PUZZLES_PATH, component: DailyPuzzlesScreen },
      { path: DAILY_PUZZLE_ARCHIVE_ROUTE, component: DailyPuzzleArchiveScreen },
      { path: DAILY_PUZZLE_ROUTE, component: DailyPuzzleLinkScreen },
    ],
  });
}
