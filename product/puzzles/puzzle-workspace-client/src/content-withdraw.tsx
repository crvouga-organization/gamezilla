import { Trans } from '@platform/lingui-solid-client/macro';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';

export function ContentWithdrawConfirm(props: {
  visible: boolean;
  title: string;
  onClose: () => void;
  onWithdraw: () => Promise<void>;
}): JSX.Element {
  return (
    <Change
      consequence="destructive"
      visible={props.visible}
      dataSet={{ testid: 'content-withdraw-dialog' }}
      onClose={() => props.onClose()}
      title={
        props.title.trim() === '' ? (
          <Trans>Withdraw this publication?</Trans>
        ) : (
          <Trans>Withdraw “{props.title.trim()}”?</Trans>
        )
      }
      message={
        <Trans>
          People will no longer find this edition to play. Your draft, saved
          attempts and earlier pack editions stay intact. You can publish a new
          edition later.
        </Trans>
      }
      submitLabel={<Trans>Withdraw</Trans>}
      successTitle={<Trans>Withdrawal saved</Trans>}
      errorTitle={<Trans>Couldn't withdraw it</Trans>}
      errorBody={
        <Trans>
          People can still find it to play. Check your connection and try again.
        </Trans>
      }
      operation={() => props.onWithdraw()}
      submitDataSet={{ testid: 'content-withdraw-confirm' }}
      cancelDataSet={{ testid: 'content-withdraw-dismiss' }}
      dismissDataSet={{ testid: 'content-withdraw-dismiss' }}
    />
  );
}
