import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

/** Getting back in without the old passkey: the saved code makes a new one. */
export function RecoveryCodeSurface(props: {
  readonly visible: boolean;
  readonly onClose: () => void;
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
    <Surface
      purpose="credentials"
      visible={props.visible}
      onClose={props.onClose}
      title={t`Use a recovery code`}
      taskId="recovery-code"
    >
      <Section purpose="form">
        <Narrative purpose="explanation">
          <Trans>
            This device gets a new passkey for your account. The old passkey
            stops working and your other devices are signed out.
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
    </Surface>
  );
}
