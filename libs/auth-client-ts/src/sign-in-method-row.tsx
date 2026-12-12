import { Handles } from '@libs/test-ids-shared-ts/handles';
import type {
  OauthProviderId,
  SignInMethodId,
} from '@pkgs/auth-root-shared-ts/sign-in-method';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { BrandIcon } from '@pkgs/ui-root-client-ts/brand-icon';
import { MenuRow } from '@pkgs/ui-root-client-ts/menu-row';
import {
  Action,
  type Operation,
  useOperation,
} from '@pkgs/ui-root-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Status } from '@pkgs/ui-root-client-ts/semantic-status';
import { StackVertical } from '@pkgs/ui-root-client-ts/stack';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { providerName } from './auth-flow-messages';
import type { LinkedIdentity } from './use-linked-identities';

const ICON_SIZE = 'md';

function AddressCaption(props: {
  readonly identity: LinkedIdentity;
}): JSX.Element {
  return (
    <Show
      when={props.identity.isPrivateEmail}
      fallback={<>{props.identity.email ?? ''}</>}
    >
      <Show
        when={props.identity.emailForwarding}
        fallback={<Trans>Hidden email · forwarding is off</Trans>}
      >
        <Trans>Hidden email ({props.identity.email ?? ''})</Trans>
      </Show>
    </Show>
  );
}

function ConnectableMethodRow(props: {
  readonly provider: OauthProviderId;
  readonly onConnect: (provider: OauthProviderId) => Promise<void>;
}): JSX.Element {
  const { i18n, t } = useLingui();
  const connect: Operation = useOperation({
    operation: () => props.onConnect(props.provider),
    get labels() {
      return {
        idle: t`Connect`,
        loading: t`Connecting…`,
        error: connect.error()?.message ?? t`Couldn't connect`,
      };
    },
  });
  return (
    <MenuRow
      title={providerName(i18n(), props.provider)}
      caption={
        <Narrative purpose="citation">
          <Trans>Not connected</Trans>
        </Narrative>
      }
      leading={<BrandIcon name={props.provider} size={ICON_SIZE} />}
      hideChevron
      trailing={
        <Action
          scope="item"
          purpose="alternative"
          operation={connect}
          dataSet={{ testid: Handles.accountLinkProvider(props.provider) }}
        />
      }
      dataSet={{ testid: Handles.accountSignInMethod(props.provider) }}
    />
  );
}

/**
 * The trailing end of a linked method's row: Remove while the account has
 * another way to sign in; otherwise a neutral "Only sign-in" tag that says
 * why it stays, instead of a button that looks pressable and does nothing.
 */
export function RemoveMethodControl(props: {
  readonly method: SignInMethodId;
  readonly removable: boolean;
  readonly onRemove: () => void;
}): JSX.Element {
  const { i18n, t } = useLingui();
  return (
    <Show
      when={props.removable}
      fallback={
        <StackVertical justify="center">
          <Status
            label={t`Only sign-in`}
            meaning="neutral"
            dataSet={{ testid: Handles.accountUnlinkProvider(props.method) }}
          />
        </StackVertical>
      }
    >
      <Action
        scope="item"
        purpose="request-removal"
        label={t`Remove`}
        name={t`Remove ${providerName(i18n(), props.method)} sign-in`}
        run={() => props.onRemove()}
        dataSet={{ testid: Handles.accountUnlinkProvider(props.method) }}
      />
    </Show>
  );
}

function LinkedMethodRow(props: {
  readonly provider: OauthProviderId;
  readonly identity: LinkedIdentity;
  readonly removable: boolean;
  readonly onRemove: (provider: OauthProviderId) => void;
}): JSX.Element {
  const { i18n } = useLingui();
  return (
    <MenuRow
      title={providerName(i18n(), props.provider)}
      caption={<AddressCaption identity={props.identity} />}
      leading={<BrandIcon name={props.provider} size={ICON_SIZE} />}
      hideChevron
      trailing={
        <RemoveMethodControl
          method={props.provider}
          removable={props.removable}
          onRemove={() => props.onRemove(props.provider)}
        />
      }
      dataSet={{
        testid: Handles.accountSignInMethod(props.provider),
        sensitive: 'true',
      }}
    />
  );
}

export function SignInMethodRow(props: {
  readonly provider: OauthProviderId;
  readonly identity: LinkedIdentity | null;
  /** False for the account's only method: it cannot be removed. */
  readonly removable: boolean;
  readonly onRemove: (provider: OauthProviderId) => void;
  /** Connects the provider; rejects with the message the row shows. */
  readonly onConnect: (provider: OauthProviderId) => Promise<void>;
}): JSX.Element {
  return (
    <Show
      when={props.identity}
      fallback={
        <ConnectableMethodRow
          provider={props.provider}
          onConnect={props.onConnect}
        />
      }
    >
      {(identity) => (
        <LinkedMethodRow
          provider={props.provider}
          identity={identity()}
          removable={props.removable}
          onRemove={props.onRemove}
        />
      )}
    </Show>
  );
}
