import { useModeration } from '@libs/moderation-client-ts/moderation-context';
import { deferredModule } from '@pkgs/async-root-shared-ts/deferred';
import { useClock } from '@pkgs/clock-client-ts/solid';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useSyncEngineInstance } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import type {
  MutationEnv,
  MutationRegistry,
} from '@pkgs/sync-engine-shared-ts/mutations-types';
import type { TurnGames } from '@pkgs/turn-game-shared-ts/game-rules';
import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import type { CreateId } from '@pkgs/uuid-shared-ts/create-id';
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
  () => import('@pkgs/sync-engine-client-ts/create-mutation-client')
);
const MUTATION_STATUS = deferredModule(
  () => import('@pkgs/sync-engine-client-ts/mutation-status')
);
const WITH_FRAMEWORK_MUTATIONS = deferredModule(
  () => import('@pkgs/sync-engine-shared-ts/with-framework-mutations')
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
