import { useClipboard } from '@platform/device-client/solid';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Transfer } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Prompt, Surface } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';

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
            copy={(text) => clipboard.writeText(text)}
            explanation={t`Shown only now. You can get a new code in your account settings.`}
            acknowledgement={t`Recovery code copied`}
            dataSet={{ testid: Handles.authRecoveryCode, sensitive: 'true' }}
          />
        </Section>
      </Prompt>
    </Surface>
  );
}
