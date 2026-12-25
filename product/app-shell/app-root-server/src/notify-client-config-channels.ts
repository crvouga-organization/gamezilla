import type { PubSub } from '@platform/pubsub-shared/interface';
import { notifyChannels } from '@platform/sync-engine-server/notify-channels';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import { serverPubSub } from '@product/app-pubsub-server/server-pubsub';
import { apiRequestAsyncLocalStorage } from '@product/app-root-shared/request-scope';

export async function notifyClientConfigChannels(
  label: string,
  explicitPubSub?: PubSub
): Promise<void> {
  const store = apiRequestAsyncLocalStorage.getStore();
  if (store === undefined) return;
  const pubsub = explicitPubSub ?? store.pubsub ?? serverPubSub();
  if (pubsub === undefined) return;
  await notifyChannels({
    pubsub,
    sql: store.sqlClient,
    topics: [clientConfigTopic()],
    label,
    now: () => store.clock.now(),
  });
}
