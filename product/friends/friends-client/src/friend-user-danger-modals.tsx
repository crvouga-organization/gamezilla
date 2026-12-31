import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type Alternative,
  Choice,
} from '@platform/ui-semantic-client/semantic-selection';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import type { ReportReason } from '@product/friends-shared/block-user-mutation';
import { Handles } from '@product/test-ids-shared/handles';

import type { JSX } from '@solidjs/web';
import { createMemo, createSignal } from 'solid-js';

type DangerProps = {
  /** The stored username, for the dialogs' handles. */
  username: string;
  /** The person as the screen names them, for the dialogs' words. */
  name: string;
  removeOpen: boolean;
  blockOpen: boolean;
  reportOpen: boolean;
  onCloseRemove: () => void;
  onCloseBlock: () => void;
  onCloseReport: () => void;
  onRemove: () => Promise<void>;
  onBlock: () => Promise<void>;
  onReport: (reason: ReportReason) => Promise<void>;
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

function BlockUserDialog(
  props: Pick<
    DangerProps,
    'username' | 'name' | 'blockOpen' | 'onCloseBlock' | 'onBlock'
  >
) {
  return (
    <Change
      consequence="destructive"
      visible={props.blockOpen}
      title={<Trans>Block {props.name}?</Trans>}
      message={
        <Trans>
          Blocking ends any friendship or friend request between you. They won't
          be able to find you or send you friend requests. You can unblock them
          from their profile later.
        </Trans>
      }
      submitLabel={<Trans>Block</Trans>}
      loadingLabel={<Trans>Blocking…</Trans>}
      successTitle={<Trans>{props.name} is blocked</Trans>}
      errorTitle={<Trans>Couldn't block {props.name}</Trans>}
      errorBody={<Trans>Check your connection and try again.</Trans>}
      submitDataSet={{ testid: Handles.friendBlockConfirm(props.username) }}
      successDataSet={{ testid: Handles.friendBlockSuccess(props.username) }}
      dismissDataSet={{ testid: Handles.friendBlockDone(props.username) }}
      operation={() => props.onBlock()}
      onClose={() => props.onCloseBlock()}
    />
  );
}

function useReportReasonOptions() {
  const { t } = useLingui();
  return createMemo((): readonly Alternative<ReportReason>[] => [
    {
      key: 'content',
      label: t`Offensive content`,
      testid: Handles.friendReportReason('content'),
    },
    {
      key: 'harassment',
      label: t`Harassment`,
      testid: Handles.friendReportReason('harassment'),
    },
    {
      key: 'spam',
      label: t`Spam`,
      testid: Handles.friendReportReason('spam'),
    },
  ]);
}

function ReportUserForm(props: {
  reason: ReportReason | null;
  onSelect: (reason: ReportReason) => void;
}): JSX.Element {
  const options = useReportReasonOptions();
  return (
    <Section purpose="form">
      <Choice<ReportReason | ''>
        purpose="classification"
        label={<Trans>Reason</Trans>}
        options={options()}
        value={props.reason ?? ''}
        change={(next) => {
          if (next !== '') props.onSelect(next);
        }}
      />
      <Narrative purpose="explanation">
        <Trans>
          Blocking ends any friendship or friend request between you. They won't
          be able to find you or send you friend requests. You can unblock them
          from their profile later.
        </Trans>
      </Narrative>
    </Section>
  );
}

function ReportUserDialog(
  props: Pick<
    DangerProps,
    'username' | 'name' | 'reportOpen' | 'onCloseReport' | 'onReport'
  >
) {
  const [reason, setReason] = createSignal<ReportReason | null>(null);
  createSteadyEffect(
    () => props.reportOpen,
    (open) => {
      if (!open) setReason(null);
    }
  );
  const submit = (): Promise<void> => {
    const selected = reason();
    if (selected === null)
      return Promise.reject(new Error('Choose a reason to report'));
    return props.onReport(selected);
  };
  return (
    <Change
      consequence="destructive"
      visible={props.reportOpen}
      title={<Trans>Report and block {props.name}?</Trans>}
      submitLabel={<Trans>Report and block</Trans>}
      submitDisabled={reason() === null}
      loadingLabel={<Trans>Queuing report and block request…</Trans>}
      successTitle={<Trans>Report and block request queued</Trans>}
      errorTitle={<Trans>Couldn't report and block {props.name}</Trans>}
      errorBody={<Trans>Try again, or block them without reporting.</Trans>}
      submitDataSet={{ testid: Handles.friendBlockConfirm(props.username) }}
      successDataSet={{ testid: Handles.friendBlockSuccess(props.username) }}
      dismissDataSet={{ testid: Handles.friendBlockDone(props.username) }}
      operation={submit}
      onClose={() => {
        setReason(null);
        props.onCloseReport();
      }}
    >
      <ReportUserForm reason={reason()} onSelect={setReason} />
    </Change>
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
        onCloseBlock={props.onCloseBlock}
        onBlock={props.onBlock}
      />
      <ReportUserDialog
        username={props.username}
        name={props.name}
        reportOpen={props.reportOpen}
        onCloseReport={props.onCloseReport}
        onReport={props.onReport}
      />
    </>
  );
}
