import { useClipboard } from '@platform/device-client/solid';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field, Transfer } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

export type RecoveryCodeDialogProps = {
  readonly code: string;
  readonly onSaved: () => void;
};

/** Shows a new recovery code the one time it can be read. */
export function RecoveryCodeDialog(
  props: RecoveryCodeDialogProps
): JSX.Element {
  const { t } = useLingui();
  const clipboard = useClipboard();
  const [blocked, setBlocked] = createSignal(false);
  const copy = async (code: string) => {
    try {
      await clipboard.writeText(code);
      setBlocked(false);
    } catch (error) {
      setBlocked(true);
      throw error;
    }
  };
  const failure = () => (blocked() ? t`Copy failed. Try again.` : null);
  return (
    <Surface
      purpose="decision"
      visible
      pending
      onClose={() => undefined}
      title={t`Save your recovery code`}
      taskId="recovery-code-saved"
    >
      <Prompt
        outcome="acknowledge"
        label={t`I saved it`}
        leave={props.onSaved}
        dataSet={{ testid: Handles.authRecoveryCodeSaved }}
      >
        <Section purpose="form">
          <Narrative purpose="explanation">
            <Trans>
              If you lose your passkey, this code gets you back into your
              account. Keep it in a password manager or write it down.
            </Trans>
          </Narrative>
          <Transfer
            purpose="record"
            label={<Trans>Recovery code</Trans>}
            value={props.code}
            copy={copy}
            explanation={
              failure() ??
              t`Shown only now. You can get a new code in your account settings.`
            }
            acknowledgement={failure() ?? t`Recovery code copied`}
            dataSet={{ testid: Handles.authRecoveryCode, sensitive: 'true' }}
          />
        </Section>
      </Prompt>
    </Surface>
  );
}

/** Getting back in without the old passkey: the saved code makes a new one. */
export function RecoveryCodeSurface(props: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onRecover: (code: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Surface
      purpose="credentials"
      visible={props.visible}
      onClose={props.onClose}
      title={t`Use a recovery code`}
      taskId="recovery-code"
    >
      <RecoveryCodeForm onRecover={props.onRecover} />
    </Surface>
  );
}

export function RecoveryCodeForm(props: {
  readonly onRecover: (code: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  const [code, setCode] = createSignal('');
  const present = () => code().trim().length > 0;
  const submit = () => {
    if (!present()) return;
    const typed = code().trim();
    setCode('');
    props.onRecover(typed);
  };
  return (
    <Section purpose="form">
      <Narrative purpose="explanation">
        <Trans>
          This device gets a new passkey for your account. The old passkey stops
          working and your other devices are signed out.
        </Trans>
      </Narrative>
      <Field
        meaning="seed"
        label={t`Recovery code`}
        help={t`The 25 letters and numbers you saved.`}
        value={code()}
        onEdit={setCode}
        onSubmit={submit}
        initial="step"
        dataSet={{
          testid: Handles.authRecoveryCodeInput,
          sensitive: 'true',
        }}
      />
      <Action
        purpose="primary"
        label={t`Make a new passkey`}
        disabled={!present()}
        run={submit}
        dataSet={{ testid: Handles.authRecoveryCodeSubmit }}
      />
    </Section>
  );
}
