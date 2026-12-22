import type { OfferedGame } from '@libs/game-puzzle-daily-shared-ts/daily-games';
import {
  DAILY_PUZZLE_DAYS_ROUTE,
  DAILY_PUZZLE_ROUTE,
  DAILY_PUZZLES_PATH,
} from '@libs/game-puzzle-daily-shared-ts/daily-puzzle-link';
import { PUZZLE_LINK_ROUTE } from '@libs/game-puzzle-shared-ts/puzzle-link';
import { defineSubClient } from '@libs/sub-client-ts/client';
import {
  deferredComponent,
  deferredModule,
} from '@pkgs/async-root-client-ts/deferred-component';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { createComponent } from 'solid-js';
import type { DailyScreen } from './daily-puzzle-screens';

const PUZZLE_LINK_SCREEN = deferredModule(() => import('./puzzle-link-screen'));
const DAILY_SCREENS = deferredModule(() => import('./daily-puzzle-screens'));

export type PuzzleLinkGames = {
  readonly turnGames: () => Promise<TurnGames>;
  readonly games: () => Promise<readonly OfferedGame[]>;
};

export function createPuzzleLinkClient(source: PuzzleLinkGames) {
  const daily = (screen: DailyScreen) =>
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
  const DailyPuzzleDaysScreen = daily('days');
  const DailyPuzzleLinkScreen = daily('day');
  return defineSubClient({
    name: 'puzzle-link',
    routes: [
      { path: PUZZLE_LINK_ROUTE, component: Screen },
      { path: DAILY_PUZZLES_PATH, component: DailyPuzzlesScreen },
      { path: DAILY_PUZZLE_DAYS_ROUTE, component: DailyPuzzleDaysScreen },
      { path: DAILY_PUZZLE_ROUTE, component: DailyPuzzleLinkScreen },
    ],
  });
}
