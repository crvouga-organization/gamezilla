import {
  type HeldTopicInput,
  runHeldTopicProgram,
} from '@platform/sync-engine-client/held-topic-program';
import {
  prepareMergeProgram,
  runMergeProgram,
} from '@platform/sync-engine-client/run-merge-program';
import { wallCreateId } from '@product/app-root-client/wall-create-id';

type ReplayContext = Parameters<typeof runMergeProgram>[3] extends (
  gamesLoaded: boolean
) => Promise<infer R>
  ? R
  : never;

const programCache: {
  boot: Promise<
    typeof import('@product/app-shell-shared/app-subs-boot') | null
  > | null;
  basicReplay: Promise<ReplayContext> | null;
  fullReplay: Promise<ReplayContext> | null;
} = {
  boot: null,
  basicReplay: null,
  fullReplay: null,
};

function loadHeldTopicsBoot() {
  programCache.boot ??= import('@product/app-shell-shared/app-subs-boot').catch(
    () => {
      programCache.boot = null;
      return null;
    }
  );
  return programCache.boot;
}

function loadReplayContext(gamesLoaded: boolean): Promise<ReplayContext> {
  const cached = gamesLoaded
    ? programCache.fullReplay
    : (programCache.basicReplay ?? programCache.fullReplay);
  if (cached !== null) return cached;
  const pending = (async (): Promise<ReplayContext> => {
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
  })();
  if (gamesLoaded) programCache.fullReplay = pending;
  else programCache.basicReplay = pending;
  void pending.catch(() => {
    if (gamesLoaded && programCache.fullReplay === pending)
      programCache.fullReplay = null;
    if (!gamesLoaded && programCache.basicReplay === pending)
      programCache.basicReplay = null;
  });
  return pending;
}

export type WatchProgramPrepareInput = {
  readonly kind: 'watch-program';
};

export async function prepare(
  input:
    | Parameters<typeof runMergeProgram>[1]
    | HeldTopicInput
    | WatchProgramPrepareInput
): Promise<void> {
  if ('kind' in input) {
    if (input.kind === 'held-topics') await loadHeldTopicsBoot();
    return;
  }
  await prepareMergeProgram(input, loadReplayContext);
}

export async function run(
  tx: Parameters<typeof runMergeProgram>[0],
  input: Parameters<typeof runMergeProgram>[1] | HeldTopicInput
) {
  if ('kind' in input) {
    const boot = await loadHeldTopicsBoot();
    if (!boot) return null;
    return runHeldTopicProgram(tx, input, boot.SQLITE_HELD_TOPICS);
  }
  return runMergeProgram(tx, input, wallCreateId, loadReplayContext);
}
