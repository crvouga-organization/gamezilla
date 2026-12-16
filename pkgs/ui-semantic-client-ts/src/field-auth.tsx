import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { BrandIcon } from '@pkgs/ui-root-client-ts/brand-icon';
import { MailIcon } from '@pkgs/ui-root-client-ts/icons';
import {
  SocialSignInButton,
  SocialSignInRoom,
} from '@pkgs/ui-root-client-ts/social-sign-in-button';
import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import { Action, type Operation, useOperation } from './semantic-action';
import { Entry } from './semantic-collection';
import { Narrative } from './semantic-content';
import { Section } from './semantic-section';
import { Loading } from './semantic-state';
import { Status } from './semantic-status';

type SignInProvider = 'google' | 'apple';
type Methods = {
  providers: readonly SignInProvider[];
  onSelect: (provider: SignInProvider) => void;
  testId: (provider: SignInProvider) => string;
  email: { start: () => void; testId: string } | undefined;
} & (
  | {
      purpose: 'authenticate';
      checking: boolean;
      unavailableReason: string | null;
    }
  | { purpose: 'verify' }
);

function providerChoices(props: Methods): JSX.Element {
  return (
    <For each={props.providers}>
      {(provider) => (
        <SocialSignInButton
          provider={provider}
          action={props.purpose === 'authenticate' ? 'signIn' : 'continue'}
          onClick={() => props.onSelect(provider)}
          dataSet={{ testid: props.testId(provider) }}
        />
      )}
    </For>
  );
}

export function SignInMethods(props: Methods): JSX.Element {
  const { t } = useLingui();
  const checking = () => props.purpose === 'authenticate' && props.checking;
  const email = () => (
    <Show when={props.email}>
      {(method) => (
        <Action
          purpose="alternative"
          label={t`Continue with email`}
          task="email"
          run={() => method().start()}
          dataSet={{ testid: method().testId }}
        />
      )}
    </Show>
  );
  const available = () =>
    checking() || props.email !== undefined || props.providers.length > 0;
  const reason = () =>
    props.purpose === 'authenticate' ? props.unavailableReason : null;
  return (
    <Show
      when={props.purpose === 'authenticate'}
      fallback={
        <>
          {email()}
          {providerChoices(props)}
        </>
      }
    >
      <Section purpose="signIn">
        <Narrative purpose="annotation">
          <Show
            when={available()}
            fallback={reason() ?? <Trans>Sign-in is not available.</Trans>}
          >
            <Trans>Choose a sign-in method</Trans>
          </Show>
        </Narrative>
        {email()}
        <SocialSignInRoom waiting={checking()}>
          <Show
            when={!checking()}
            fallback={
              <Loading
                scope="section"
                caption={<Trans>Loading sign-in methods…</Trans>}
              />
            }
          >
            {providerChoices(props)}
          </Show>
        </SocialSignInRoom>
      </Section>
    </Show>
  );
}

type CredentialAction =
  | { state: 'available'; connect: () => Promise<void>; testId: string }
  | { state: 'removable'; remove: () => void; testId: string }
  | { state: 'required'; testId: string }
  | { state: 'unavailable' };

type CredentialProps = {
  method: SignInProvider | 'email';
  name: string;
  testId: string;
  address?: JSX.Element;
  change: CredentialAction;
};

function ConnectCredential(props: {
  change: Extract<CredentialAction, { state: 'available' }>;
}) {
  const { t } = useLingui();
  const connect: Operation = useOperation({
    operation: () => props.change.connect(),
    get labels() {
      return {
        idle: t`Connect`,
        loading: t`Connecting…`,
        error: connect.error()?.message ?? t`Couldn't connect`,
      };
    },
  });
  return (
    <Action
      scope="item"
      purpose="alternative"
      operation={connect}
      dataSet={{ testid: props.change.testId }}
    />
  );
}

function CredentialControl(props: { change: CredentialAction; name: string }) {
  const { t } = useLingui();
  return (
    <Switch>
      <Match
        when={props.change.state === 'available' ? props.change : undefined}
      >
        {(action) => <ConnectCredential change={action()} />}
      </Match>
      <Match
        when={props.change.state === 'required' ? props.change : undefined}
      >
        {(action) => (
          <Section purpose="acknowledgement">
            <Status
              label={t`Only sign-in`}
              meaning="neutral"
              dataSet={{ testid: action().testId }}
            />
          </Section>
        )}
      </Match>
      <Match
        when={props.change.state === 'removable' ? props.change : undefined}
      >
        {(action) => (
          <Action
            scope="item"
            purpose="request-removal"
            label={t`Remove`}
            name={t`Remove ${props.name} sign-in`}
            run={() => action().remove()}
            dataSet={{ testid: action().testId }}
          />
        )}
      </Match>
    </Switch>
  );
}

export function Credential(props: CredentialProps): JSX.Element {
  return (
    <Entry
      behavior="read"
      title={props.name}
      identity={
        <Show
          when={props.method === 'email' ? undefined : props.method}
          fallback={<MailIcon size="md" color="icon" />}
          keyed
        >
          {(provider) => <BrandIcon name={provider} size="md" />}
        </Show>
      }
      description={
        <Show
          when={props.change.state !== 'available'}
          fallback={
            <Narrative purpose="citation">
              <Trans>Not connected</Trans>
            </Narrative>
          }
        >
          {props.address}
        </Show>
      }
      control={<CredentialControl change={props.change} name={props.name} />}
      dataSet={
        props.change.state === 'available'
          ? { testid: props.testId }
          : { testid: props.testId, sensitive: 'true' }
      }
    />
  );
}
