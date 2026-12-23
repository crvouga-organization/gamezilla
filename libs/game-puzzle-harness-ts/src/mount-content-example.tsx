import {
  LAST_LOCAL_ACCOUNT_ID_KEY,
  SESSION_TOKEN_KEY,
} from '@libs/auth-shared-ts/auth-storage-keys';
import { ModerationProvider } from '@libs/moderation-client-ts/moderation-context';
import { shippedModerationRules } from '@libs/moderation-shared-ts/moderation-rules';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { ClipboardProvider } from '@pkgs/device-client-ts/solid';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { InteractionHost } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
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
