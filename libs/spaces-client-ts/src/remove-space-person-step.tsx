import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Identity } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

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
