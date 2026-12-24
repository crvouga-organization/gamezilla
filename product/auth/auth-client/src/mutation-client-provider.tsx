import { useModeration } from '@product/moderation-client/moderation-context';
import { deferredModule } from '@platform/async-shared/deferred';
import { useClock } from '@platform/clock-client/solid';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import type {
  MutationEnv,
  MutationRegistry,
} from '@platform/sync-engine-shared/mutations-types';
import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import { useCreateId } from '@platform/uuid-client/solid';
import type { CreateId } from '@platform/uuid-shared/create-id';
import type { JSX } from '@solidjs/web';
import { onCleanup, type ParentProps, untrack } from 'solid-js';

import { useRulesAuth } from './use-rules-auth';

type DeferredMutationClientOptions = {
  readonly engine: SyncEngine;
  readonly registry: MutationRegistry | undefined;
  readonly env: MutationEnv;
  readonly clientId: string;
  readonly createId: CreateId;
};

const CREATE_MUTATION_CLIENT = deferredModule(
  () => import('@platform/sync-engine-client/create-mutation-client')
);
const MUTATION_STATUS = deferredModule(
  () => import('@platform/sync-engine-client/mutation-status')
);
const WITH_FRAMEWORK_MUTATIONS = deferredModule(
  () => import('@platform/sync-engine-shared/with-framework-mutations')
);

function createDeferredMutationClient(
  options: DeferredMutationClientOptions
): MutationClient {
  const { engine } = options;
  let pending: Promise<MutationClient> | undefined;
  const ensureClient = (): Promise<MutationClient> => {
    pending ??= Promise.all([
      CREATE_MUTATION_CLIENT.load(),
      MUTATION_STATUS.load(),
      WITH_FRAMEWORK_MUTATIONS.load(),
    ]).then(
      ([
        { createMutationClient },
        { awaitMutationVerdict },
        { withFrameworkMutations },
      ]) =>
        createMutationClient({
          db: engine.db,
          ...(options.registry === undefined
            ? {}
            : { registry: withFrameworkMutations(options.registry) }),
          env: options.env,
          ids: { clientId: options.clientId },
          createId: options.createId,
          connectivity: {
            isOnline: () => engine.status.getSnapshot().online,
          },
          awaitVerdict: (mutationId, retryWhile) =>
            awaitMutationVerdict(engine, mutationId, retryWhile),
          onQueued: ({ mutation, args, capture }) => {
            engine.wakeUploads();
            engine.notifyLocalMutation(mutation, args, capture);
          },
        })
    );
    return pending;
  };
  return {
    query: (query) => engine.db.query(query),
    mutate: async (mutation, args, retryWhile) => {
      const resolved = await ensureClient();
      return resolved.mutate(mutation, args, retryWhile);
    },
    drain: async () => {
      if (pending === undefined) {
        return;
      }
      const resolved = await ensureClient();
      await resolved.drain();
    },
  };
}

/** Product wrapper: injects rules auth into the sync-engine mutation client. */
export function MutationClientProvider(
  props: ParentProps<{
    readonly registry?: MutationRegistry | undefined;
    readonly turnGames: TurnGames;
  }>
): JSX.Element {
  const engine = useSyncEngineInstance();
  const auth = useRulesAuth();
  const clock = useClock();
  const createId = useCreateId();
  const moderation = useModeration();
  const env: MutationEnv = {
    get actorId() {
      return untrack(() => auth.userId);
    },
    get deviceId() {
      return untrack(() => auth.deviceId);
    },
    get accountId() {
      return untrack(() => auth.accountId);
    },
    get isAnon() {
      return untrack(() => auth.isAnon);
    },
    now: () => new Date(clock.now()),
    createId,
    get turnGames() {
      return untrack(() => props.turnGames);
    },
    get contentRules() {
      return untrack(moderation);
    },
  };
  const client = createDeferredMutationClient({
    engine,
    registry: untrack(() => props.registry),
    env,
    clientId: untrack(() => auth.deviceId),
    createId,
  });
  const unregisterMutationDrain = engine.registerMutationDrain(() =>
    client.drain()
  );
  onCleanup(() => {
    void client.drain().then(unregisterMutationDrain, unregisterMutationDrain);
  });
  return (
    <MutationClientContext value={client}>
      {props.children}
    </MutationClientContext>
  );
}
