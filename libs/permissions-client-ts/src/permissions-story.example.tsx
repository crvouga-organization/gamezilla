import { AuthClientProvider } from '@libs/auth-client-ts/auth-client-provider';
import { AuthModalsProvider } from '@libs/auth-client-ts/auth-modals-provider';
import { ConfigServiceProvider } from '@libs/auth-client-ts/config-service-context';
import type { AuthClientPort } from '@pkgs/auth-root-shared-ts/auth-client-port';
import { LoggerProvider } from '@pkgs/logger-client-ts/solid';
import { SecureStorageStoreProvider } from '@pkgs/secure-storage-root-client-ts/solid';
import { createInMemorySecureStorage } from '@pkgs/secure-storage-root-shared-ts/impl-memory';
import { createSecureStorageStore } from '@pkgs/secure-storage-root-shared-ts/secure-storage-store';
import type { MutationClient } from '@pkgs/sync-engine-client-ts/create-mutation-client';
import { MutationClientContext } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { SyncEngineProvider } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { SyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-port';
import { INITIAL_SYNC_STATUS } from '@pkgs/sync-engine-client-ts/sync-status';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Heading, Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section, Task } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { IdProvider } from '@pkgs/uuid-client-ts/solid';
import type { JSX } from '@solidjs/web';
import { createJSXDecorator } from 'storybook-solidjs-vite';

export const withToolbar = createJSXDecorator((Story) => (
  <Section purpose="inspector">
    <Task>
      <Section purpose="unit">
        <Heading purpose="topic">Play with friends</Heading>
        <Phrase purpose="description">
          Join an open space or host one and invite your friends.
        </Phrase>
      </Section>
      <Section purpose="heading">
        <Action
          label="Browse spaces"
          purpose="alternative"
          run={() => undefined}
        />
        <Story />
      </Section>
    </Task>
    <Task>
      <Section purpose="unit">
        <Heading purpose="topic">Recent spaces</Heading>
        <Phrase purpose="listing">Friday game night</Phrase>
        <Phrase purpose="description">Chess · 2 players</Phrase>
      </Section>
      <Section purpose="unit">
        <Phrase purpose="listing">Weekend word club</Phrase>
        <Phrase purpose="description">Word Tiles · 4 players</Phrase>
      </Section>
    </Task>
  </Section>
));

export function StoryHostButton(): JSX.Element {
  return (
    <Action purpose="primary" label="Host a space" run={() => undefined} />
  );
}

function unused(): never {
  throw new Error('A signed-out story visitor never calls this');
}

const STATUS = { ...INITIAL_SYNC_STATUS, online: true, hasEverSynced: true };
const done = async () => undefined;
const nothing = {
  getSnapshot: () => [],
  getHydrated: () => true,
  subscribe: () => () => undefined,
};

const EMPTY_ENGINE: SyncEngine = {
  db: {
    connect: done,
    disconnect: done,
    query: async () => [],
    run: unused,
    transaction: unused,
    prepare: unused,
  },
  watch: () => nothing,
  openQuery: unused,
  connect: done,
  disconnect: done,
  clearLocalData: done,
  waitForFirstSync: done,
  refreshQueries: done,
  subscribeQuery: unused,
  subscribeQueries: unused,
  status: { getSnapshot: () => STATUS, subscribe: () => () => undefined },
  mutationOutcome: unused,
  mutationFeedback: unused,
  listRejections: unused,
  unheardRefusals: unused,
  pendingMutationCount: unused,
  wakeUploads: () => undefined,
  notifyLocalMutation: () => undefined,
  ensurePush: () => undefined,
  openOperation: unused,
  blobs: { put: unused },
  cancelUnacceptedMutation: unused,
  registerMutationDrain: unused,
};

const NO_WRITES: MutationClient = {
  query: async () => [],
  mutate: unused,
  drain: done,
};

const SIGNED_OUT = { session: null, isHydrated: true, error: null };

const SIGNED_OUT_PORT: AuthClientPort = {
  provider: 'story',
  session: {
    getSnapshot: () => SIGNED_OUT,
    subscribe: () => () => undefined,
    refresh: done,
  },
  signIn: unused,
  requestEmailLink: unused,
  signInWithEmailLink: unused,
  signOut: unused,
  signOutEverywhere: unused,
  listIdentities: unused,
  prepareLink: unused,
  linkProvider: unused,
  unlinkProvider: unused,
  createSeparateAccount: unused,
  getFreshToken: async () => null,
};

const quietLogger: Parameters<typeof LoggerProvider>[0]['value'] = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => quietLogger,
};

export const withSignedOutVisitor = createJSXDecorator((Story) => (
  <LoggerProvider value={quietLogger}>
    <ConfigServiceProvider value={{ getApiUrl: () => '' }}>
      <SyncEngineProvider value={EMPTY_ENGINE}>
        <AuthClientProvider port={SIGNED_OUT_PORT}>
          <SecureStorageStoreProvider
            value={createSecureStorageStore(createInMemorySecureStorage())}
          >
            <MutationClientContext value={NO_WRITES}>
              <IdProvider createId={() => 'story-id'} random={() => 0.5}>
                <AuthModalsProvider>
                  <Story />
                </AuthModalsProvider>
              </IdProvider>
            </MutationClientContext>
          </SecureStorageStoreProvider>
        </AuthClientProvider>
      </SyncEngineProvider>
    </ConfigServiceProvider>
  </LoggerProvider>
));
