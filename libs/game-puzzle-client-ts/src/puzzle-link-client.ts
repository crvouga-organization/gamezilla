import type { DailyGame } from '@libs/game-puzzle-daily-shared-ts/daily-games';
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
import type { JSX } from '@solidjs/web';
import { createComponent } from 'solid-js';

const PUZZLE_LINK_SCREEN = deferredModule(() => import('./puzzle-link-screen'));
const DAILY_PUZZLES_SCREEN = deferredModule(
  () => import('./daily-puzzles-screen')
);
const DAILY_PUZZLE_DAYS_SCREEN = deferredModule(
  () => import('./daily-puzzle-days-screen')
);
const DAILY_PUZZLE_LINK_SCREEN = deferredModule(
  () => import('./daily-puzzle-link-screen')
);

export type PuzzleLinkGames = {
  readonly turnGames: () => Promise<TurnGames>;
  readonly dailyGames: () => Promise<readonly DailyGame[]>;
};

type DailyScreen = (props: {
  readonly games: readonly DailyGame[];
}) => JSX.Element;

export function createPuzzleLinkClient(source: PuzzleLinkGames) {
  const dailyScreen = (load: () => Promise<DailyScreen>) =>
    deferredComponent(async () => {
      const [component, games] = await Promise.all([
        load(),
        source.dailyGames(),
      ]);
      return { default: () => createComponent(component, { games }) };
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
  const DailyPuzzlesScreen = dailyScreen(
    async () => (await DAILY_PUZZLES_SCREEN.load()).DailyPuzzlesScreen
  );
  const DailyPuzzleDaysScreen = dailyScreen(
    async () => (await DAILY_PUZZLE_DAYS_SCREEN.load()).DailyPuzzleDaysScreen
  );
  const DailyPuzzleLinkScreen = dailyScreen(
    async () => (await DAILY_PUZZLE_LINK_SCREEN.load()).DailyPuzzleLinkScreen
  );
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
