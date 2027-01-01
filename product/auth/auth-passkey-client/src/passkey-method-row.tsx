import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Continuation,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Credential } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

export type PasskeyWays = {
  readonly create: () => void;
  readonly signIn: () => void;
};

export function PasskeySignIn(props: {
  readonly continuation?: Continuation | undefined;
  readonly signIn: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="primary"
      label={t`Use a saved passkey`}
      name={t`Use a saved passkey to sign in`}
      task="passkey"
      run={props.signIn}
      continuation={props.continuation}
      dataSet={{ testid: Handles.authPasskeySignIn }}
    />
  );
}

export function CreatePasskeyAccount(props: {
  readonly create: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="signIn">
      <Narrative purpose="annotation">
        <Trans>
          New here? Set up a passkey with your fingerprint, face or screen lock.
        </Trans>
      </Narrative>
      <Action
        purpose="alternative"
        label={t`Create account`}
        name={t`Create account with a passkey`}
        task="passkey"
        run={props.create}
        dataSet={{ testid: Handles.authPasskeyCreate }}
      />
    </Section>
  );
}

export function PasskeyMethodRow(props: {
  readonly name: LocalizedString;
  readonly linked: boolean;
  /** False for the account's only method: it cannot be removed. */
  readonly removable: boolean;
  readonly onConnect: () => Promise<void>;
  readonly onRemove: () => void;
}): JSX.Element {
  const unlink = Handles.accountUnlinkProvider('passkey');
  return (
    <Credential
      method="passkey"
      name={props.name}
      testId={Handles.accountSignInMethod('passkey')}
      address={<Trans>Fingerprint, face or screen lock</Trans>}
      change={
        !props.linked
          ? {
              state: 'available',
              connect: () => props.onConnect(),
              testId: Handles.accountLinkProvider('passkey'),
            }
          : props.removable
            ? {
                state: 'removable',
                remove: () => props.onRemove(),
                testId: unlink,
              }
            : { state: 'required', testId: unlink }
      }
    />
  );
}

export function RecoveryCodeRow(props: {
  readonly onRenew: () => Promise<void>;
}): JSX.Element {
  const { t } = useLingui();
  const renew = useOperation({
    operation: () => props.onRenew(),
    get labels() {
      return {
        idle: t`Get a new code`,
        loading: t`Waiting…`,
        error: t`Couldn't make a new code`,
      };
    },
  });
  return (
    <Entry
      behavior="read"
      topic="recoveryCode"
      title={<Trans>Recovery code</Trans>}
      description={<Trans>A new code replaces the one you saved</Trans>}
      control={
        <Action
          scope="item"
          purpose="alternative"
          operation={renew}
          dataSet={{ testid: Handles.accountRecoveryCodeRenew }}
        />
      }
    />
  );
}
