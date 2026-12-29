import type { SubServerCtx } from '@product/app-module-shared/server';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { requireRequestStore } from '@product/app-root-shared/request-scope';
import { appAuth } from '@product/auth-shared/auth-context';
import { placeWanted } from '@product/observatory-shared/live-reporting';
import type { ObservatoryPorts } from './ports';

async function askForPlace(accountId: string): Promise<void> {
  const pubsub = requireRequestStore().pubsub ?? serverPubSub();
  const { topic, data } = placeWanted(accountId);
  await pubsub?.publish(topic, data);
}

export function observatoryPorts(ctx: SubServerCtx): ObservatoryPorts {
  return {
    clock: ctx.clock,
    createId: ctx.createId,
    askForPlace,
  };
}

export async function authContext(request: Request) {
  const store = requireRequestStore();
  return appAuth(
    await store.sessionAuth.resolveAuthContext(store.sqlClient, request)
  );
}
