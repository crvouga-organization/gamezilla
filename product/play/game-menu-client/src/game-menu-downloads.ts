import { deferredModule } from '@platform/async-client/deferred-component';

const GAME_MENU = deferredModule(() => import('./game-menu'));

export async function preloadGameMenu(game: {
  readonly bots: boolean;
}): Promise<void> {
  const menu = await GAME_MENU.load();
  if (game.bots) await menu.preloadPlayScreens();
}

type Download = () => Promise<unknown>;

function createWarmer(download: Download): () => Promise<void> {
  let ready = false;
  let warming: Promise<void> | undefined;
  return () => {
    if (ready) return Promise.resolve();
    warming ??= download().then(
      () => {
        ready = true;
        warming = undefined;
      },
      () => {
        warming = undefined;
      }
    );
    return warming;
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
