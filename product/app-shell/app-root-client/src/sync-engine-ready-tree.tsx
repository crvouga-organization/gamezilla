import { deferredComponent } from '@platform/async-client/deferred-component';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { SqlClientProvider } from '@platform/sql-context-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  SyncEnginePaintGateProvider,
  SyncEngineProvider,
  useSyncEngine,
} from '@platform/sync-engine-client/sync-engine-context';
import { Signal } from '@platform/ui-semantic-client/semantic-status';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { LocalDbReadyProvider } from '@product/app-env-client/local-db-ready-context';
import { exposeMutationsForTests } from '@product/app-root-shared/test-mutations';
import { AuthModalsProviderCore } from '@product/auth-client/auth-modals-context';
import { AuthSyncBridge } from '@product/auth-client/auth-sync-bridge';
import { MutationClientProvider } from '@product/auth-client/mutation-client-provider';
import { useSignInCapabilities } from '@product/auth-client/sign-in-capabilities-context';
import type { SignInModalProps } from '@product/auth-client/sign-in-modal';
import { useSignedOutNotice } from '@product/auth-client/signed-out-notice';
import { OpeningStep } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { type Accessor, Show, untrack } from 'solid-js';
import { AppClientConfig } from './app-client-config';
import { useAppSubs } from './app-subs-context';
import { AppUiProvider } from './app-ui-provider';
import type { ReadySyncEngine } from './create-sync-engine-boot-state';
import { DeviceEntityBootstrap } from './device-bootstrap';
import { useAppHost } from './embedded-app-context';
import { useLocalIdentity } from './identity-context';
import { SyncLocalDataActions } from './local-data-actions';
import { SyncStatusLiveBridge } from './sync-status-context';

const SAYS_IT_OPENS = {
  fallback: () => <Signal event="opening" />,
  whenMissing: 'say-so',
} as const;

const DeferredSignInModal = deferredComponent(
  () => import('@product/auth-client/sign-in-modal'),
  'SignInModal',
  SAYS_IT_OPENS
);
const DeferredSignOutConfirmationModal = deferredComponent(
  () => import('@product/auth-client/sign-out-confirmation-modal'),
  'SignOutConfirmationModal',
  SAYS_IT_OPENS
);
const DeferredRecoveryCodeDialog = deferredComponent(
  () => import('@product/auth-passkey-client/recovery-code-dialog'),
  'RecoveryCodeDialog',
  SAYS_IT_OPENS
);
const DeferredSignedOutNoticeBanner = deferredComponent(
  () => import('@product/auth-client/signed-out-notice-banner'),
  'SignedOutNoticeBanner',
  { fallback: () => null }
);

export function useBootSignIn() {
  const identity = useLocalIdentity();
  const { notice } = useSignedOutNotice();
  let methods = { google: false, apple: false };
  return {
    methods: () => methods,
    remember: (known: typeof methods | null) => {
      if (known !== null) methods = known;
    },
    signedOut: () => identity.sessionToken() === null && notice() !== null,
  };
}

export type BootSignIn = ReturnType<typeof useBootSignIn>;

function OpeningSignInModal(props: SignInModalProps): JSX.Element {
  const { t } = useLingui();
  return (
    <DeferredSignInModal
      visible={props.visible}
      onClose={props.onClose}
      resumePending={props.resumePending}
      methodsLoading={props.methodsLoading}
      providers={props.providers}
      onSignIn={props.onSignIn}
      onCreateSeparate={props.onCreateSeparate}
      onError={props.onError}
      signInUnavailableReason={
        props.signInUnavailableReason === null
          ? null
          : t`Sign-in isn’t available right now. Close this dialog and reload the app to try again.`
      }
    />
  );
}

export function EngineDialogs(props: {
  readonly signIn: BootSignIn;
  readonly opening?: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const { useOwnName } = useAppSubs();
  const capabilities = useSignInCapabilities();
  const opening = untrack(() => props.opening);
  if (!opening) {
    createSteadyEffect(
      () =>
        capabilities.ready
          ? { google: capabilities.google, apple: capabilities.apple }
          : null,
      (known) => props.signIn.remember(known)
    );
  }
  return (
    <AuthModalsProviderCore
      signInModal={opening ? OpeningSignInModal : DeferredSignInModal}
      recoveryCodeDialog={DeferredRecoveryCodeDialog}
      signOutModal={DeferredSignOutConfirmationModal}
      usePasskeyLabel={opening ? () => () => '' : useOwnName}
    >
      <Show when={props.signIn.signedOut()}>
        <DeferredSignedOutNoticeBanner />
      </Show>
      {props.children}
    </AuthModalsProviderCore>
  );
}

function SyncStatusBridge(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = useSyncEngine();
  return (
    <SyncStatusLiveBridge status={engine.status}>
      {props.children}
    </SyncStatusLiveBridge>
  );
}

function MutationsTestHook(props: {
  readonly ready: ReadySyncEngine;
}): JSX.Element {
  const host = useAppHost();
  const client = useMutationClient();
  const ready = untrack(() => props.ready);
  if (host.documentHistory) {
    exposeMutationsForTests(
      client.mutate,
      ready.registry ?? ready.loadRegistry ?? (() => Promise.resolve({}))
    );
  }
  return null;
}

function SessionSubProviders(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const subs = useAppSubs();
  return (
    <SyncLocalDataActions>
      <DeviceEntityBootstrap>
        <subs.Session>
          <OpeningStep afterReveal>{props.children}</OpeningStep>
        </subs.Session>
      </DeviceEntityBootstrap>
    </SyncLocalDataActions>
  );
}

export type ReadyEngineTreeProps = {
  readonly ready: ReadySyncEngine;
  readonly signIn?: BootSignIn | undefined;
  readonly userId: string;
  readonly deviceId: string;
  readonly paintReady: () => boolean;
  readonly localDbReady?: Accessor<boolean> | undefined;
  readonly children: JSX.Element;
};

export default function ReadyEngineTree(
  props: ReadyEngineTreeProps
): JSX.Element {
  const ready = untrack(() => props.ready);
  const signIn = untrack(() => props.signIn) ?? useBootSignIn();
  const env = useClientEnv();
  const dbReady = untrack(() => props.localDbReady ?? (() => true));
  return (
    <LocalDbReadyProvider value={dbReady}>
      <SyncEnginePaintGateProvider ready={props.paintReady}>
        <SyncEngineProvider value={ready.engine}>
          <SyncStatusBridge>
            <SqlClientProvider value={ready.engine.db}>
              <AuthSyncBridge serverDemand={env.serverDemand}>
                <MutationClientProvider
                  registry={ready.registry}
                  turnGames={ready.turnGames}
                >
                  <MutationsTestHook ready={ready} />
                  <AppClientConfig>
                    <AppUiProvider>
                      <EngineDialogs signIn={signIn}>
                        <OpeningStep afterReveal>
                          <SessionSubProviders>
                            {props.children}
                          </SessionSubProviders>
                        </OpeningStep>
                      </EngineDialogs>
                    </AppUiProvider>
                  </AppClientConfig>
                </MutationClientProvider>
              </AuthSyncBridge>
            </SqlClientProvider>
          </SyncStatusBridge>
        </SyncEngineProvider>
      </SyncEnginePaintGateProvider>
    </LocalDbReadyProvider>
  );
}
