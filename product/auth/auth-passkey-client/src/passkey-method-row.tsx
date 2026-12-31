import type { LocalizedString } from '@platform/i18n-shared/localized-string';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Credential } from '@platform/ui-semantic-client/semantic-field';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

export type PasskeyWays = {
  readonly create: () => void;
  readonly signIn: () => void;
};

export function PasskeyChoices(props: {
  readonly ways: PasskeyWays;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Action
        purpose="primary"
        label={t`Create account with a passkey`}
        task="passkey"
        run={() => props.ways.create()}
        dataSet={{ testid: Handles.authPasskeyCreate }}
      />
      <Action
        purpose="alternative"
        label={t`Sign in with a passkey`}
        task="passkey"
        run={() => props.ways.signIn()}
        dataSet={{ testid: Handles.authPasskeySignIn }}
      />
      <Narrative purpose="annotation">
        <Trans>
          A passkey is your fingerprint, face or screen lock. No password and no
          email.
        </Trans>
      </Narrative>
    </>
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
