import {
  type HeldTopicInput,
  runHeldTopicProgram,
} from '@platform/sync-engine-client/held-topic-program';
import type {
  MergeTablesPrepareInput,
  ProgramPrepareInput,
} from '@platform/sync-engine-client/merge-preparation';
import {
  prepareMergeReplay,
  prepareMergeTables,
  runMergeProgram,
} from '@platform/sync-engine-client/run-merge-program';
import { wallCreateId } from '@product/app-root-client/wall-create-id';

type ReplayContext = Awaited<ReturnType<Parameters<typeof runMergeProgram>[3]>>;

const heldTopicsCache: {
  pending: Promise<
    typeof import('@product/app-shell-shared/app-subs-boot') | null
  > | null;
} = { pending: null };
const replayContextCache: {
  base: Promise<ReplayContext> | null;
  withGames: Promise<ReplayContext> | null;
} = { base: null, withGames: null };

function loadHeldTopics() {
  if (heldTopicsCache.pending === null) {
    const pending = import('@product/app-shell-shared/app-subs-boot').catch(
      () => {
        if (heldTopicsCache.pending === pending) heldTopicsCache.pending = null;
        return null;
      }
    );
    heldTopicsCache.pending = pending;
  }
  return heldTopicsCache.pending;
}

function loadReplayContext(gamesLoaded: boolean): Promise<ReplayContext> {
  const existing = gamesLoaded
    ? replayContextCache.withGames
    : (replayContextCache.base ?? replayContextCache.withGames);
  if (existing !== null) return existing;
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
      if (gamesLoaded && replayContextCache.withGames === pending)
        replayContextCache.withGames = null;
      if (!gamesLoaded && replayContextCache.base === pending)
        replayContextCache.base = null;
      throw error;
    });
  if (gamesLoaded) replayContextCache.withGames = pending;
  else replayContextCache.base = pending;
  return pending;
}

function isPrepareInput(
  input: unknown
): input is ProgramPrepareInput | MergeTablesPrepareInput {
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
    await prepareMergeReplay(loadReplayContext, input.gamesLoaded);
    return;
  }
  if (input.target === 'packed-tables') {
    await prepareMergeTables(loadReplayContext, input);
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
