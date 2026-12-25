import { runMergeProgram } from '@platform/sync-engine-client/run-merge-program';
import { wallCreateId } from '@product/app-root-client/wall-create-id';

async function loadReplayContext(gamesLoaded: boolean) {
  const [mutations, plugins, moderation] = await Promise.all([
    import('@product/app-shell-shared/app-subs-mutations'),
    import('@product/app-shell-shared/boot-game-plugins'),
    import('@product/moderation-shared/moderation-rules'),
  ]);
  if (gamesLoaded) await plugins.loadBootGamePlugins();
  return {
    registry: await mutations.loadAppMutations(),
    services: {
      turnGames: plugins.BOOT_TURN_GAMES,
      contentRules: moderation.shippedModerationRules().current(),
    },
  };
}
export function run(
  tx: Parameters<typeof runMergeProgram>[0],
  input: Parameters<typeof runMergeProgram>[1]
) {
  return runMergeProgram(tx, input, wallCreateId, loadReplayContext);
}
