import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@product/auth-shared/auth-storage-keys';
import { ModerationProvider } from '@product/moderation-client/moderation-context';
import { shippedModerationRules } from '@product/moderation-shared/moderation-rules';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { ClipboardProvider } from '@platform/device-client/solid';
import { SecureStorageStoreProvider } from '@platform/secure-storage-client/solid';
import { createInMemorySecureStorage } from '@platform/secure-storage-shared/impl-memory';
import { createSecureStorageStore } from '@platform/secure-storage-shared/secure-storage-store';
import type { MutationClient } from '@platform/sync-engine-client/create-mutation-client';
import { MutationClientContext } from '@platform/sync-engine-client/mutation-client-context';
import { SyncEngineProvider } from '@platform/sync-engine-client/sync-engine-context';
import type { SyncEngine } from '@platform/sync-engine-client/sync-engine-port';
import { InteractionHost } from '@platform/ui-semantic-client/semantic-page';
import { IdProvider } from '@platform/uuid-client/solid';
import { contentClient, recordContentResult } from './content-actions';
import { ContentExampleClient } from './content-example-client';
import { ContentExampleHost } from './content-example-host';
import type { ContentHarness } from './content-system';

export async function mountContentExample(
  s: ContentHarness,
  clientId: string,
  engine?: SyncEngine
) {
  const client = contentClient(s, clientId);
  const store = createSecureStorageStore(createInMemorySecureStorage());
  await store.write(LAST_LOCAL_ACCOUNT_ID_KEY, client.actorId);
  await store.hydrate(LAST_LOCAL_ACCOUNT_ID_KEY);
  await store.hydrate(SESSION_TOKEN_KEY);
  const ports = s.session.ports;
  const mutations: MutationClient = {
    ...client.mutationClient,
    async mutate(mutation, args) {
      const result = await client.mutationClient.mutate(mutation, args);
      recordContentResult(s, clientId, { name: mutation.name, args }, result);
      return result;
    },
  };
  const view = renderWithI18n(() => (
    <SecureStorageStoreProvider value={store}>
      <ClockProvider clock={ports.clock} timers={ports.timers}>
        <IdProvider createId={ports.createId} random={ports.random}>
          <SyncEngineProvider value={engine ?? client.engine}>
            <MutationClientContext value={mutations}>
              <ClipboardProvider value={{ writeText: () => Promise.resolve() }}>
                <InteractionHost scope="simulation">
                  <ModerationProvider rules={shippedModerationRules()}>
                    <ContentExampleHost>
                      <ContentExampleClient
                        gameId={s.game.id}
                        title={s.game.title}
                        content={s.content}
                        client={s.game.client}
                      />
                    </ContentExampleHost>
                  </ModerationProvider>
                </InteractionHost>
              </ClipboardProvider>
            </MutationClientContext>
          </SyncEngineProvider>
        </IdProvider>
      </ClockProvider>
    </SecureStorageStoreProvider>
  ));
  const unmount = () => view.unmount();
  s.screens.add(unmount);
  return {
    ...view,
    unmount: () => {
      if (s.screens.delete(unmount)) unmount();
    },
  };
}
