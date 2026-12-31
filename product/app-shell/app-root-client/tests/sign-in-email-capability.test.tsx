import { afterEach, describe, expect, test } from 'bun:test';
import { i18n } from '@lingui/core';
import { KvImplInMemory } from '@platform/kv-shared/impl-in-memory';
import { I18nProvider } from '@platform/lingui-solid-client/runtime';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { Prompt } from '@platform/ui-semantic-client/semantic-surface';
import { createInMemoryClientPorts } from '@product/app-root-client/in-memory-client-ports';
import { createOfflineNetworkController } from '@product/app-root-client/offline-network-controller';
import { wallClientEnv } from '@product/app-root-client/wall-client-env';
import {
  type SignInCapabilities,
  SignInCapabilitiesProvider,
} from '@product/auth-client/sign-in-capabilities-context';
import { SignInLinkRequiredContent } from '@product/auth-client/sign-in-link-required';
import { SignInModalBody } from '@product/auth-client/sign-in-modal-body';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, screen } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';
import { silentOfflineLogger } from './offline-test-logger';
import { renderChrome } from './render-chrome';

afterEach(cleanup);

const PERSON: SignInCapabilities = {
  google: true,
  apple: true,
  email: false,
  ready: true,
};

function renderWith(
  capabilities: SignInCapabilities,
  ui: () => JSX.Element
): void {
  renderChrome(() => (
    <I18nProvider i18n={i18n}>
      <SignInCapabilitiesProvider value={capabilities}>
        {ui()}
      </SignInCapabilitiesProvider>
    </I18nProvider>
  ));
}

function signInBody(providers: readonly OauthProviderId[]): () => JSX.Element {
  return () => (
    <SignInModalBody
      providers={providers}
      signInUnavailableReason={null}
      onPress={() => undefined}
      onContinueWithEmail={() => undefined}
      passkeys={null}
    />
  );
}

type LinkRequired = Parameters<typeof SignInLinkRequiredContent>[0]['link'];

const MATCHED_ACCOUNT: LinkRequired = Object.assign(
  new Error('auth: link_required'),
  {
    token: 'pending-link',
    email: 'a•••@example.test',
    provider: 'google' as const,
    providers: ['email', 'google'] as const,
  }
);

function connectAccounts(): JSX.Element {
  return (
    <SignInLinkRequiredContent
      link={MATCHED_ACCOUNT}
      onProve={() => undefined}
      onSeparate={() => undefined}
      onClose={() => undefined}
      onContinueWithEmail={() => undefined}
    />
  );
}

describe('a person choosing how to sign in', () => {
  test('holds the provider space while sign-in methods load', () => {
    const [loading, setLoading] = createSignal(true);
    renderWith(PERSON, () => (
      <SignInModalBody
        methodsLoading={loading()}
        providers={['google', 'apple']}
        signInUnavailableReason={null}
        onPress={() => undefined}
        onContinueWithEmail={() => undefined}
        passkeys={null}
      />
    ));
    const room = screen
      .getByText('Loading sign-in methods…')
      .closest('[data-component="SocialSignInRoom"]');
    expect(room).toBeTruthy();
    expect(screen.queryByTestId(Handles.authMethodGoogle)).toBeNull();
    setLoading(false);
    flush();
    expect(room?.contains(screen.getByTestId(Handles.authMethodGoogle))).toBe(
      true
    );
    expect(room?.contains(screen.getByTestId(Handles.authMethodApple))).toBe(
      true
    );
  });

  test('sees what signing in keeps, Google and Apple, and no email', () => {
    renderWith(PERSON, signInBody(['google', 'apple']));
    expect(screen.getByText(/Your guest progress is kept/)).toBeTruthy();
    expect(screen.getByTestId(Handles.authMethodGoogle)).toBeTruthy();
    expect(screen.getByTestId(Handles.authMethodApple)).toBeTruthy();
    expect(screen.queryByTestId(Handles.authMethodEmail)).toBeNull();
    expect(screen.queryByText('Continue with email')).toBeNull();
  });

  test('is told sign-in is not available when no provider is enabled', () => {
    renderWith({ ...PERSON, google: false, apple: false }, signInBody([]));
    expect(screen.getByText('Sign-in is not available.')).toBeTruthy();
    expect(screen.queryByText(/Your guest progress is kept/)).toBeNull();
    expect(screen.queryByTestId(Handles.authMethodEmail)).toBeNull();
  });

  test('is not offered email to connect accounts, even when the matched account has it', () => {
    renderWith(PERSON, connectAccounts);
    expect(screen.getByTestId(Handles.authLinkWith('google'))).toBeTruthy();
    expect(screen.queryByTestId(Handles.authMethodEmail)).toBeNull();
  });
});

test('a person waiting for sign-in methods keeps the Not now footer in place', () => {
  const [loading, setLoading] = createSignal(true);
  renderWith(PERSON, () => (
    <Prompt outcome="cancel" label="Not now" leave={() => undefined}>
      <SignInModalBody
        methodsLoading={loading()}
        providers={['google', 'apple']}
        signInUnavailableReason={null}
        onPress={() => undefined}
        onContinueWithEmail={() => undefined}
        passkeys={null}
      />
    </Prompt>
  ));
  expect(screen.getByText('Loading sign-in methods…')).toBeTruthy();
  expect(screen.getByText('Not now')).toBeTruthy();
  setLoading(false);
  flush();
  expect(screen.getByTestId(Handles.authMethodGoogle)).toBeTruthy();
});

describe('a client with email sign-in enabled', () => {
  const SYNTHETIC: SignInCapabilities = { ...PERSON, email: true };

  test('offers email beside the providers', () => {
    renderWith(SYNTHETIC, signInBody(['google']));
    expect(screen.getByTestId(Handles.authMethodEmail)).toBeTruthy();
    expect(screen.getByTestId(Handles.authMethodGoogle)).toBeTruthy();
  });

  test('offers email before any provider is known', () => {
    renderWith(
      { ...SYNTHETIC, google: false, apple: false, ready: false },
      () => (
        <SignInModalBody
          methodsLoading
          providers={[]}
          signInUnavailableReason={null}
          onPress={() => undefined}
          onContinueWithEmail={() => undefined}
          passkeys={null}
        />
      )
    );
    expect(screen.getByTestId(Handles.authMethodEmail)).toBeTruthy();
    expect(screen.queryByText('Sign-in is not available.')).toBeNull();
  });

  test('offers email to connect accounts', () => {
    renderWith(SYNTHETIC, connectAccounts);
    expect(screen.getByTestId(Handles.authMethodEmail)).toBeTruthy();
  });
});

test("the environment people's browser and native apps run never turns email sign-in on", () => {
  const env = wallClientEnv({
    http: {
      fetch: () => Promise.reject(new Error('This check performs no HTTP')),
    },
    serverUrl: 'https://api.example.test',
    offline: createOfflineNetworkController(
      new KvImplInMemory(),
      silentOfflineLogger
    ),
    objectStore: createInMemoryClientPorts().objectStore,
    room: () => {
      throw new Error('This check opens no room');
    },
  });
  expect(env.emailSignIn).toBeUndefined();
  expect('emailSignIn' in env).toBe(false);
});
