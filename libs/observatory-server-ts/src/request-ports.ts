import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import { appAuth } from '@libs/auth-shared-ts/auth-context';
import { serverPubSub } from '@libs/pubsub-server-ts/server-pubsub';
import type { SubServerCtx } from '@libs/sub-shared-ts/server';
import { presenceWake } from './observatory-wake';
import type { ObservatoryPorts } from './ports';

function requestWake(announce: typeof presenceWake): () => Promise<void> {
  return async () => {
    const store = requireRequestStore();
    const pubsub = store.pubsub ?? serverPubSub();
    if (pubsub === undefined) return;
    await announce({
      pubsub,
      sql: store.sqlClient,
      now: () => store.clock.now(),
    })();
  };
}

export function observatoryPorts(ctx: SubServerCtx): ObservatoryPorts {
  return {
    clock: ctx.clock,
    createId: ctx.createId,
    presenceChanged: requestWake(presenceWake),
  };
}

export async function authContext(request: Request) {
  const store = requireRequestStore();
  return appAuth(
    await store.sessionAuth.resolveAuthContext(store.sqlClient, request)
  );
}
