import { requireRequestStore } from '@product/app-root-shared/request-scope';
import { appAuth } from '@product/auth-shared/auth-context';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import type { SubServerCtx } from '@product/app-module-shared/server';
import { frameWake, presenceWake } from './observatory-wake';
import type { ObservatoryPorts, SyntheticPopulationPortFactory } from './ports';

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

export function observatoryPorts(
  ctx: SubServerCtx,
  population: SyntheticPopulationPortFactory
): ObservatoryPorts {
  return {
    clock: ctx.clock,
    createId: ctx.createId,
    population: population({ clock: ctx.clock, createId: ctx.createId }),
    presenceChanged: requestWake(presenceWake),
    frameChanged: requestWake(frameWake),
  };
}

export async function authContext(request: Request) {
  const store = requireRequestStore();
  return appAuth(
    await store.sessionAuth.resolveAuthContext(store.sqlClient, request)
  );
}
