import {
  type HeldTopicInput,
  runHeldTopicProgram,
} from '@platform/sync-engine-client/held-topic-program';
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
export async function run(
  tx: Parameters<typeof runMergeProgram>[0],
  input: Parameters<typeof runMergeProgram>[1] | HeldTopicInput
) {
  if ('kind' in input) {
    const boot = await import('@product/app-shell-shared/app-subs-boot').catch(
      () => null
    );
    if (!boot) return null;
    return runHeldTopicProgram(tx, input, boot.SQLITE_HELD_TOPICS);
  }
  return runMergeProgram(tx, input, wallCreateId, loadReplayContext);
}
