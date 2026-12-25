import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type RenameSpaceModalViewProps = {
  readonly visible: boolean;
  /** The name being typed; empty clears the custom title. */
  readonly value: string;
  /** The moderation policy refuses this name; Save is off. */
  readonly refused: boolean;
  readonly onChangeValue: (value: string) => void;
  readonly onClose: () => void;
  /** Saves the name; a dialog of its own follows with the wait and the outcome. */
  readonly operation: () => Promise<void>;
};

function SpaceNameField(
  props: Pick<RenameSpaceModalViewProps, 'value' | 'refused' | 'onChangeValue'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="rename">
      <Field
        meaning="proper-name"
        label={<Trans>Space name</Trans>}
        value={props.value}
        onEdit={(next) => props.onChangeValue(next)}
        invalid={props.refused}
        placeholder={t`Give your space a name`}
        initial
        dataSet={{ testid: Handles.spaceRenameInput }}
      />
      <Show when={!props.refused}>
        <Narrative purpose="metadata">
          <Show
            when={props.value.trim() === ''}
            fallback={<Trans>Clear it to name the space after its host.</Trans>}
          >
            <Trans>Leave it empty to name the space after its host.</Trans>
          </Show>
        </Narrative>
      </Show>
      <Show when={props.refused}>
        <Narrative
          purpose="annotation"
          meaning="failure"
          update="urgent"
          testId={Handles.spaceRenameNotAllowed}
        >
          <Trans>That name isn't allowed. Try a different one.</Trans>
        </Narrative>
      </Show>
    </Section>
  );
}

/** The host's rename for a space, refusing a disallowed name as it is typed. */
export function RenameSpaceModalView(
  props: RenameSpaceModalViewProps
): JSX.Element {
  return (
    <Change
      consequence="change"
      visible={props.visible}
      onClose={() => props.onClose()}
      title={<Trans>Rename space</Trans>}
      submitLabel={<Trans>Save</Trans>}
      operation={() => props.operation()}
      submitDisabled={props.refused}
      loadingLabel={<Trans>Saving…</Trans>}
      successTitle={<Trans>Space renamed</Trans>}
      errorTitle={<Trans>Couldn't rename space</Trans>}
      errorBody={
        <Trans>
          The name hasn't changed. Check your connection and try again.
        </Trans>
      }
      taskId="rename-space"
      submitDataSet={{ testid: Handles.spaceRenameConfirm }}
      cancelDataSet={{ testid: Handles.spaceRenameCancel }}
      dismissDataSet={{ testid: Handles.spaceMutationDismiss }}
    >
      <SpaceNameField
        value={props.value}
        refused={props.refused}
        onChangeValue={props.onChangeValue}
      />
    </Change>
  );
}
