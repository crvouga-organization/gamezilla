import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { IconButton } from '@pkgs/ui-root-client-ts/icon-button';
import { CopyIcon, ShuffleIcon } from '@pkgs/ui-root-client-ts/icons';
import { PickerSection } from '@pkgs/ui-root-client-ts/picker-section';
import { Field } from '@pkgs/ui-root-client-ts/semantic-field';
import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';
import type { JSX } from '@solidjs/web';

export function AvatarEditorSeedField(props: {
  /**
   * The draft's own seed, not the effective one: empty while the person is
   * retyping it (the avatar falls back to their default look meanwhile).
   */
  seed: string;
  onSeedChange: (seed: string) => void;
  onRandomize: () => void;
  onCopy: () => void;
  disabled?: boolean | undefined;
}): JSX.Element {
  const { t } = useLingui();

  return (
    <PickerSection label={<Trans>Seed</Trans>}>
      <StackHorizontal gap="sm" align="end">
        <StackVertical grow>
          <Field
            meaning="seed"
            value={props.seed}
            placeholder={t`Empty: your default look`}
            onEdit={props.onSeedChange}
            accessibleName={t`Seed`}
            disabled={props.disabled === true}
            dataSet={{ testid: Handles.profileAvatarSeed }}
          />
        </StackVertical>
        <IconButton
          size="lg"
          background="surface"
          onClick={props.onRandomize}
          disabled={props.disabled === true}
          label={t`Randomize`}
        >
          <ShuffleIcon size="md" />
        </IconButton>
        <IconButton
          size="lg"
          background="surface"
          onClick={() => props.onCopy()}
          disabled={props.disabled === true}
          label={t`Copy seed`}
        >
          <CopyIcon size="md" />
        </IconButton>
      </StackHorizontal>
    </PickerSection>
  );
}
