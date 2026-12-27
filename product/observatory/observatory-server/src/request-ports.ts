import type { SubServerCtx } from '@product/app-module-shared/server';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import { appAuth } from '@product/auth-shared/auth-context';
import { placeWanted } from '@product/observatory-shared/live-reporting';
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

async function askForPlace(accountId: string): Promise<void> {
  const pubsub = requireRequestStore().pubsub ?? serverPubSub();
  const { topic, data } = placeWanted(accountId);
  await pubsub?.publish(topic, data);
}

export function observatoryPorts(ctx: SubServerCtx): ObservatoryPorts {
  return {
    clock: ctx.clock,
    createId: ctx.createId,
    presenceChanged: requestWake(presenceWake),
    askForPlace,
  };
}

export async function authContext(request: Request) {
  const store = requireRequestStore();
  return appAuth(
    await store.sessionAuth.resolveAuthContext(store.sqlClient, request)
  );
}
