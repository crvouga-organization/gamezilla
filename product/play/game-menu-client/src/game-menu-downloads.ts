import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import { perStart } from '@platform/cache-shared/fresh-start';

export const GameSettingsScreen = deferredComponent(
  () => import('./game-settings-screen'),
  'GameSettingsScreen'
);

export const PuzzlePacksExperience = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-packs-experience'),
  'PuzzlePacksExperience'
);

const GAME_MENU = deferredModule(() => import('./game-menu'));

export async function preloadGameMenu(game: {
  readonly bots: boolean;
}): Promise<void> {
  const menu = await GAME_MENU.load();
  if (game.bots) await menu.preloadPlayScreens();
}

type Download = () => Promise<unknown>;

type Warmth = { ready: boolean; warming: Promise<void> | undefined };

function createWarmer(download: Download): () => Promise<void> {
  const warmth = perStart((): Warmth => ({ ready: false, warming: undefined }));
  return () => {
    const warm = warmth();
    if (warm.ready) return Promise.resolve();
    warm.warming ??= download().then(
      () => {
        warm.ready = true;
        warm.warming = undefined;
      },
      () => {
        warm.warming = undefined;
      }
    );
    return warm.warming;
  };
}

export function warmInTurn(
  stages: readonly (readonly (Download | undefined)[])[]
): () => Promise<void> {
  const warmers = stages.map((stage) =>
    stage.flatMap((download) =>
      download === undefined ? [] : [createWarmer(download)]
    )
  );
  return async () => {
    for (const stage of warmers) await Promise.all(stage.map((warm) => warm()));
  };
}
