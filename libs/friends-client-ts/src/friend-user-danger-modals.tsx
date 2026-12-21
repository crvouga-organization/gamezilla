import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

type DangerProps = {
  /** The stored username, for the dialogs' handles. */
  username: string;
  /** The person as the screen names them, for the dialogs' words. */
  name: string;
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
    'username' | 'name' | 'removeOpen' | 'onCloseRemove' | 'onRemove'
  >
) {
  return (
    <Change
      consequence="delete"
      visible={props.removeOpen}
      title={<Trans>Remove {props.name} from your friends?</Trans>}
      message={
        <Trans>
          You stop seeing each other in your friends lists. You can send a new
          friend request later.
        </Trans>
      }
      submitLabel={<Trans>Remove</Trans>}
      loadingLabel={<Trans>Removing friend…</Trans>}
      successTitle={<Trans>Friend removed</Trans>}
      errorTitle={<Trans>Couldn't remove {props.name}</Trans>}
      errorBody={
        <Trans>
          You're still friends. Check your connection and try again.
        </Trans>
      }
      submitDataSet={{ testid: Handles.friendRemoveConfirm(props.username) }}
      cancelDataSet={{ testid: Handles.friendRemoveCancel(props.username) }}
      successDataSet={{ testid: Handles.friendRemoveSuccess(props.username) }}
      dismissDataSet={{ testid: Handles.friendRemoveDone(props.username) }}
      operation={() => props.onRemove()}
      onClose={() => props.onCloseRemove()}
    />
  );
}

function BlockFailureTitle(props: {
  name: string;
  reporting: boolean | undefined;
}): JSX.Element {
  return (
    <Show
      when={props.reporting}
      fallback={<Trans>Couldn't block {props.name}</Trans>}
    >
      <Trans>Couldn't report and block {props.name}</Trans>
    </Show>
  );
}

function BlockUserDialog(
  props: Pick<
    DangerProps,
    'username' | 'name' | 'blockOpen' | 'reporting' | 'onCloseBlock' | 'onBlock'
  >
) {
  return (
    <Change
      consequence="destructive"
      visible={props.blockOpen}
      title={
        props.reporting ? (
          <Trans>Report and block {props.name}?</Trans>
        ) : (
          <Trans>Block {props.name}?</Trans>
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
          <Trans>Blocking…</Trans>
        )
      }
      successTitle={
        props.reporting ? (
          <Trans>Report and block request queued</Trans>
        ) : (
          <Trans>{props.name} is blocked</Trans>
        )
      }
      errorTitle={
        <BlockFailureTitle name={props.name} reporting={props.reporting} />
      }
      errorBody={
        props.reporting ? (
          <Trans>Try again, or block them without reporting.</Trans>
        ) : (
          <Trans>Check your connection and try again.</Trans>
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
        name={props.name}
        removeOpen={props.removeOpen}
        onCloseRemove={props.onCloseRemove}
        onRemove={props.onRemove}
      />
      <BlockUserDialog
        username={props.username}
        name={props.name}
        blockOpen={props.blockOpen}
        reporting={props.reporting ?? false}
        onCloseBlock={props.onCloseBlock}
        onBlock={props.onBlock}
      />
    </>
  );
}
