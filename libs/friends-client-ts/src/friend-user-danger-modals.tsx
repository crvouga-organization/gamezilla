import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';

type DangerProps = {
  username: string;
  removeOpen: boolean;
  blockOpen: boolean;
  reporting?: boolean;
  onCloseRemove: () => void;
  onCloseBlock: () => void;
  onRemove: () => Promise<void>;
  onBlock: () => Promise<void>;
};
function RemoveFriendDialog(
  props: Pick<
    DangerProps,
    'username' | 'removeOpen' | 'onCloseRemove' | 'onRemove'
  >
) {
  return (
    <Change
      consequence="delete"
      visible={props.removeOpen}
      title={<Trans>Remove friend?</Trans>}
      message={<Trans>They will be removed from your friends list.</Trans>}
      submitLabel={<Trans>Remove</Trans>}
      loadingLabel={<Trans>Removing friend…</Trans>}
      successTitle={<Trans>Friend removed</Trans>}
      errorTitle={<Trans>This friend could not be removed. Try again.</Trans>}
      submitDataSet={{ testid: Handles.friendRemoveConfirm(props.username) }}
      cancelDataSet={{ testid: Handles.friendRemoveCancel(props.username) }}
      successDataSet={{ testid: Handles.friendRemoveSuccess(props.username) }}
      dismissDataSet={{ testid: Handles.friendRemoveDone(props.username) }}
      operation={() => props.onRemove()}
      onClose={() => props.onCloseRemove()}
    />
  );
}

function BlockUserDialog(
  props: Pick<
    DangerProps,
    'username' | 'blockOpen' | 'reporting' | 'onCloseBlock' | 'onBlock'
  >
) {
  return (
    <Change
      consequence="destructive"
      visible={props.blockOpen}
      title={
        props.reporting ? (
          <Trans>Report and block this player?</Trans>
        ) : (
          <Trans>Block this user?</Trans>
        )
      }
      message={
        <Trans>
          Blocking ends any friendship or friend request between you. They won't
          be able to find you or send you friend requests. You can unblock them
          from their profile later.
        </Trans>
      }
      submitLabel={
        props.reporting ? <Trans>Report and block</Trans> : <Trans>Block</Trans>
      }
      loadingLabel={
        props.reporting ? (
          <Trans>Queuing report and block request…</Trans>
        ) : (
          <Trans>Blocking user…</Trans>
        )
      }
      successTitle={
        props.reporting ? (
          <Trans>Report and block request queued</Trans>
        ) : (
          <Trans>User blocked</Trans>
        )
      }
      errorTitle={
        props.reporting ? (
          <Trans>
            Could not queue your request. Try again or block the player without
            reporting.
          </Trans>
        ) : (
          <Trans>This user could not be blocked. Try again.</Trans>
        )
      }
      submitDataSet={{ testid: Handles.friendBlockConfirm(props.username) }}
      successDataSet={{ testid: Handles.friendBlockSuccess(props.username) }}
      dismissDataSet={{ testid: Handles.friendBlockDone(props.username) }}
      operation={() => props.onBlock()}
      onClose={() => props.onCloseBlock()}
    />
  );
}

export function FriendUserDangerModals(props: DangerProps): JSX.Element {
  return (
    <>
      <RemoveFriendDialog
        username={props.username}
        removeOpen={props.removeOpen}
        onCloseRemove={props.onCloseRemove}
        onRemove={props.onRemove}
      />
      <BlockUserDialog
        username={props.username}
        blockOpen={props.blockOpen}
        reporting={props.reporting ?? false}
        onCloseBlock={props.onCloseBlock}
        onBlock={props.onBlock}
      />
    </>
  );
}
