import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import { defineSubClient } from '@product/app-module-client/client';
import {
  DAILY_PUZZLE_ARCHIVE_ROUTE,
  DAILY_PUZZLE_ROUTE,
  DAILY_PUZZLES_PATH,
} from '@product/game-puzzle-daily-shared/daily-puzzle-link';
import { PUZZLE_LINK_ROUTE } from '@product/game-puzzle-shared/puzzle-link';
import { createComponent } from 'solid-js';
import { DailyArchiveProvider } from './daily-archive-visit';
import type { DailyPuzzleScreen } from './daily-puzzle-screens';
import type { PuzzleLinkGames } from './puzzle-link-games';

const PUZZLE_LINK_SCREEN = deferredModule(() => import('./puzzle-link-screen'));
const DAILY_SCREENS = deferredModule(() => import('./daily-puzzle-screens'));

export function createPuzzleLinkClient(
  loadGames: () => Promise<PuzzleLinkGames>
) {
  const dailyScreen = (screen: DailyPuzzleScreen) =>
    deferredComponent(async () => {
      const [loaded, { daily: games }] = await Promise.all([
        DAILY_SCREENS.load(),
        loadGames(),
      ]);
      return { default: loaded.dailyPuzzleScreens(games)[screen] };
    });
  const Screen = deferredComponent(async () => {
    const [loaded, { linked: games }] = await Promise.all([
      PUZZLE_LINK_SCREEN.load(),
      loadGames(),
    ]);
    return {
      default: () => createComponent(loaded.PuzzleLinkScreen, { games }),
    };
  });
  const DailyPuzzlesScreen = dailyScreen('today');
  const DailyPuzzleArchiveScreen = dailyScreen('archive');
  const DailyPuzzleLinkScreen = dailyScreen('day');
  return defineSubClient({
    name: 'puzzle-link',
    session: DailyArchiveProvider,
    routes: [
      {
        path: '/result/:board',
        component: deferredComponent(
          () => import('./result-link-screen'),
          'ResultLinkScreen'
        ),
      },
      { path: PUZZLE_LINK_ROUTE, component: Screen },
      { path: DAILY_PUZZLES_PATH, component: DailyPuzzlesScreen },
      { path: DAILY_PUZZLE_ARCHIVE_ROUTE, component: DailyPuzzleArchiveScreen },
      { path: DAILY_PUZZLE_ROUTE, component: DailyPuzzleLinkScreen },
    ],
  });
}
