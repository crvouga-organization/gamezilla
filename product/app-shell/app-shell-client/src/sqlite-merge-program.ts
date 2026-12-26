import { LOCAL_WRITE_CAPTURE } from '@platform/sync-engine-client/create-mutation-client';
import {
  type HeldTopicInput,
  runHeldTopicProgram,
} from '@platform/sync-engine-client/held-topic-program';
import type { ProgramPrepareInput } from '@platform/sync-engine-client/merge-preparation';
import { runMergeProgram } from '@platform/sync-engine-client/run-merge-program';
import { wallCreateId } from '@product/app-root-client/wall-create-id';

type ReplayContext = Awaited<
  ReturnType<Parameters<typeof runMergeProgram>[3]>
>;

let heldTopicsPromise: Promise<
  typeof import('@product/app-shell-shared/app-subs-boot') | null
> | null = null;
const replayContextCache = new Map<boolean, Promise<ReplayContext>>();

function loadHeldTopics() {
  if (heldTopicsPromise === null) {
    const pending = import('@product/app-shell-shared/app-subs-boot').catch(
      () => {
        if (heldTopicsPromise === pending) heldTopicsPromise = null;
        return null;
      }
    );
    heldTopicsPromise = pending;
  }
  return heldTopicsPromise;
}

function loadReplayContext(gamesLoaded: boolean): Promise<ReplayContext> {
  const existing =
    replayContextCache.get(gamesLoaded) ??
    (!gamesLoaded ? replayContextCache.get(true) : undefined);
  if (existing !== undefined) return existing;
  const pending = Promise.all([
    import('@product/app-shell-shared/app-subs-mutations'),
    import('@product/app-shell-shared/boot-game-plugins'),
    import('@product/moderation-shared/moderation-rules'),
  ])
    .then(async ([mutations, plugins, moderation]) => {
      if (gamesLoaded) await plugins.loadBootGamePlugins();
      return {
        registry: await mutations.loadAppMutations(),
        services: {
          turnGames: plugins.BOOT_TURN_GAMES,
          contentRules: moderation.shippedModerationRules().current(),
        },
      };
    })
    .catch((error: unknown) => {
      if (replayContextCache.get(gamesLoaded) === pending)
        replayContextCache.delete(gamesLoaded);
      throw error;
    });
  replayContextCache.set(gamesLoaded, pending);
  return pending;
}

function isPrepareInput(input: unknown): input is ProgramPrepareInput {
  return (
    typeof input === 'object' &&
    input !== null &&
    'kind' in input &&
    input.kind === 'prepare' &&
    'target' in input
  );
}

export async function prepare(input: unknown): Promise<void> {
  if (!isPrepareInput(input)) return;
  if (input.target === 'held-topics') {
    await loadHeldTopics();
    return;
  }
  if (input.target === 'replay') {
    await Promise.all([
      loadReplayContext(input.gamesLoaded),
      LOCAL_WRITE_CAPTURE.load(),
    ]);
  }
}

export async function run(
  tx: Parameters<typeof runMergeProgram>[0],
  input: Parameters<typeof runMergeProgram>[1] | HeldTopicInput
) {
  if ('kind' in input) {
    const boot = await loadHeldTopics();
    if (!boot) return null;
    return runHeldTopicProgram(tx, input, boot.SQLITE_HELD_TOPICS);
  }
  return runMergeProgram(tx, input, wallCreateId, loadReplayContext);
}
