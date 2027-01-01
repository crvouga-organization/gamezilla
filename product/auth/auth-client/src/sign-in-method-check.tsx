import { HttpNetworkError } from '@platform/http-client-shared/http-network-error';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { AuthFlowError } from '@platform/sign-in-client/auth-flow-error';
import type { SignInMethodId } from '@platform/sign-in-shared/sign-in-method';
import {
  Action,
  useOperation,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  explained,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { authFlowReason, providerName } from './auth-flow-messages';
import { AddressCaption } from './sign-in-method-row';
import type { LinkedIdentity } from './use-linked-identities';

type Conflict = {
  readonly method: SignInMethodId;
  readonly message: string;
};

export function useMethodConnection() {
  const { i18n, t } = useLingui();
  const report = useOutcome();
  const [conflict, setConflict] = createSignal<Conflict | null>(null);
  const attempt = async <T extends SignInMethodId>(
    method: T,
    connect: (provider: T) => Promise<void>
  ) => {
    try {
      await connect(method);
    } catch (error) {
      const name = providerName(i18n(), method);
      const reason = authFlowReason(i18n(), error);
      if (error instanceof HttpNetworkError && reason !== null)
        throw explained(reason);
      if (
        error instanceof AuthFlowError &&
        (error.code === 'provider_already_linked' ||
          error.code === 'identity_already_linked')
      ) {
        const message =
          error.code === 'provider_already_linked'
            ? t`${name} is already connected to this account.`
            : t`That ${name} account already signs in to a different account here.`;
        setConflict({ method, message });
        report({ result: 'failed', message });
        return;
      }
      report({
        result: 'failed',
        message: reason ?? t`Couldn't connect ${name}.`,
      });
    }
  };
  const refresh = async (read: () => Promise<void>) => {
    await read();
    setConflict(null);
  };
  return { conflict, attempt, refresh };
}

function SavedMethod(props: {
  readonly identity: LinkedIdentity;
  readonly conflict: Conflict | null;
}): JSX.Element {
  const { i18n } = useLingui();
  const method = () => props.identity.provider;
  return (
    <Entry
      behavior="read"
      title={providerName(i18n(), method())}
      description={
        <>
          <Show
            when={method() !== 'passkey'}
            fallback={<Trans>Fingerprint, face or screen lock</Trans>}
          >
            <AddressCaption identity={props.identity} />
          </Show>
          <Show when={props.conflict?.method === method()}>
            {props.conflict?.message}
          </Show>
        </>
      }
      control={
        <Status
          meaning="neutral"
          label={<Trans>Saved</Trans>}
          dataSet={{ testid: Handles.accountUnlinkProvider(method()) }}
        />
      }
      dataSet={{
        testid: Handles.accountSignInMethod(method()),
        sensitive: 'true',
      }}
    />
  );
}

type MethodsToCheckProps = {
  readonly identities: readonly LinkedIdentity[];
  readonly conflict: Conflict | null;
};

function SavedMethods(props: MethodsToCheckProps): JSX.Element {
  const { i18n } = useLingui();
  const pending = () => {
    const conflict = props.conflict;
    return props.identities.some((row) => row.provider === conflict?.method)
      ? null
      : conflict;
  };
  return (
    <>
      <For each={props.identities}>
        {(identity) => (
          <SavedMethod identity={identity} conflict={props.conflict} />
        )}
      </For>
      <Show when={pending()}>
        {(conflict) => (
          <Entry
            behavior="read"
            title={providerName(i18n(), conflict().method)}
            description={conflict().message}
            dataSet={{ testid: Handles.accountSignInMethod(conflict().method) }}
          />
        )}
      </Show>
      <Show when={props.identities.length === 0 && !props.conflict}>
        <Entry
          behavior="read"
          title={<Trans>No sign-in methods to show yet</Trans>}
          description={
            <Trans>
              Connect to the internet and refresh to check this account.
            </Trans>
          }
        />
      </Show>
    </>
  );
}

export function MethodsToCheck(
  props: MethodsToCheckProps & { readonly onRefresh: () => Promise<void> }
): JSX.Element {
  const { t } = useLingui();
  const refresh = useOperation({
    inlineError: true,
    operation: () => props.onRefresh(),
    get labels() {
      return {
        idle: t`Refresh`,
        loading: t`Checking…`,
        error: t`Couldn't refresh sign-in methods.`,
      };
    },
  });
  const summary = () => {
    if (props.conflict) return t`Refresh before making more changes.`;
    return props.identities.length > 0
      ? t`Saved on this device. These methods may be out of date.`
      : t`Sign-in methods unavailable.`;
  };
  return (
    <Collection
      scope="topic"
      title={<Trans>Sign-in methods</Trans>}
      summary={
        <Show when={refresh.failureMessage()} fallback={summary()}>
          {(message) => (
            <Phrase purpose="annotation" meaning="failure" update="urgent">
              {message()}
            </Phrase>
          )}
        </Show>
      }
      help={
        <Action
          scope="item"
          purpose="alternative"
          name={t`Refresh sign-in methods`}
          task="refresh"
          operation={refresh}
          dataSet={{ testid: `${Handles.accountSignInMethods}-refresh` }}
        />
      }
    >
      <SavedMethods identities={props.identities} conflict={props.conflict} />
    </Collection>
  );
}
