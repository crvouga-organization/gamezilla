import { Trans } from '@platform/lingui-solid-client/macro';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Identity } from '@platform/ui-semantic-client/semantic-identity';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';

export type RemoveSpacePersonStepProps = {
  readonly visible: boolean;
  readonly name: string;
  readonly onClose: () => void;
  readonly operation: () => Promise<void>;
};

export function RemoveSpacePersonStep(
  props: RemoveSpacePersonStepProps
): JSX.Element {
  return (
    <Change
      visible={props.visible}
      taskId="remove-space-person"
      consequence="destructive"
      title={<Trans>Remove person?</Trans>}
      subject={<Identity name={props.name} />}
      message={
        <Trans>
          They will leave this space. They can choose to join again through the
          space link.
        </Trans>
      }
      submitLabel={<Trans>Remove person</Trans>}
      loadingLabel={<Trans>Removing…</Trans>}
      successTitle={
        <Phrase
          purpose="citation"
          dataSet={{ testid: Handles.spaceRemoveSuccess }}
        >
          <Trans>{props.name} removed</Trans>
        </Phrase>
      }
      successBody={<Trans>They can rejoin with the link.</Trans>}
      errorTitle={<Trans>Couldn't remove person</Trans>}
      errorBody={
        <Trans>
          {props.name} is still in the space. Check your connection and try
          again.
        </Trans>
      }
      submitDataSet={{ testid: Handles.spaceRemoveConfirm }}
      dismissDataSet={{ testid: Handles.spaceMutationDismiss }}
      onClose={props.onClose}
      operation={props.operation}
    />
  );
}
