import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  explained,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type Alternative,
  Choice,
} from '@platform/ui-semantic-client/semantic-selection';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { useCreateId } from '@platform/uuid-client/solid';
import {
  blockUserMutation,
  type ReportReason,
} from '@product/friends-shared/block-user-mutation';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import { createMemo, createSignal, Show } from 'solid-js';

export type SafetyChoice = 'block' | ReportReason;
export type SafetySubmission = (
  userId: string,
  choice: SafetyChoice
) => Promise<void>;

export function usePlayerSafety() {
  const allowed = useCan(PERMISSION.friendsUse);
  const client = useMutationClient();
  const id = useCreateId();
  const submit: SafetySubmission = async (userId, choice) => {
    const result = await client.mutate(blockUserMutation, {
      userId,
      ...(choice === 'block'
        ? { blockId: id() }
        : { report: choice, reportOnly: true as const }),
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
  return () => (allowed() ? submit : undefined);
}

export function useReportReasonOptions() {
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
    { key: 'spam', label: t`Spam`, testid: Handles.friendReportReason('spam') },
    {
      key: 'cheating',
      label: t`Suspected cheating`,
      testid: Handles.friendReportReason('cheating'),
    },
  ]);
}

type SafetyProps = {
  userId: string;
  name: string;
  submit: SafetySubmission | undefined;
  compact?: boolean;
  /** In a match, cheating is never a general player report. */
  matchReport?:
    | {
        readonly explanation: string;
        readonly send?: (userId: string) => Promise<void>;
      }
    | undefined;
};
type SelectedPlayer = { id: string; name: string };

export function PlayerSafety(props: SafetyProps) {
  const { t } = useLingui();
  const [selected, setSelected] = createSignal<SelectedPlayer | null>(null);
  return (
    <Show
      when={
        props.submit && props.userId && !props.userId.startsWith('deleted:')
      }
    >
      <Action
        scope="item"
        purpose="support"
        opens="dialog"
        label={props.compact ? t`Safety` : t`Block or report`}
        name={
          props.compact
            ? t`Safety, block or report ${props.name}`
            : t`Block or report ${props.name}`
        }
        run={() => {
          setSelected({ id: props.userId, name: props.name });
        }}
        dataSet={{ testid: `player-safety-${props.userId}` }}
      />
      <Show when={selected()}>
        {(player) => (
          <PlayerSafetyDialog
            userId={props.userId}
            player={player()}
            submit={props.submit}
            matchReport={props.matchReport}
            close={() => setSelected(null)}
          />
        )}
      </Show>
    </Show>
  );
}

type DialogProps = Pick<SafetyProps, 'userId' | 'submit' | 'matchReport'> & {
  player: SelectedPlayer;
  close: () => void;
};

function useSafetyAction(props: DialogProps, choice: () => SafetyChoice) {
  const { t } = useLingui();
  const matchReport = createMemo(() =>
    choice() === 'cheating' ? props.matchReport : undefined
  );
  const labels = createMemo(() => {
    if (choice() === 'block')
      return {
        submit: t`Block`,
        loading: t`Blocking…`,
        success: t`Block queued`,
      };
    if (matchReport())
      return {
        submit: t`Send match report`,
        loading: t`Sending…`,
        success: t`Report sent`,
      };
    return {
      submit: t`Send report`,
      loading: t`Queuing report…`,
      success: t`Report queued`,
    };
  });
  const send = async () => {
    const player = props.player;
    if (props.userId !== player.id || !props.submit)
      throw new Error('Player unavailable');
    const report = matchReport();
    if (report) {
      if (!report.send) throw explained(report.explanation);
      return report.send(player.id);
    }
    await props.submit(player.id, choice());
  };
  return { matchReport, labels, send };
}

function PlayerSafetyDialog(props: DialogProps) {
  const { t } = useLingui();
  const [choice, setChoice] = createSignal<SafetyChoice>('block');
  const reasons = useReportReasonOptions();
  const blocking = () => choice() === 'block';
  const { matchReport, labels, send } = useSafetyAction(props, choice);
  return (
    <Change
      visible={true}
      consequence={matchReport() ? 'change' : 'destructive'}
      title={<Trans>Block or report {props.player.name}?</Trans>}
      submitLabel={labels().submit}
      submitDisabled={!!matchReport() && !matchReport()?.send}
      loadingLabel={labels().loading}
      successTitle={labels().success}
      errorTitle={
        blocking()
          ? t`Couldn't block this player`
          : t`Couldn't report this player`
      }
      errorBody={<Trans>Check your connection and try again.</Trans>}
      submitDataSet={{ testid: 'player-safety-submit' }}
      cancelDataSet={{ testid: 'player-safety-cancel' }}
      dismissDataSet={{ testid: 'player-safety-done' }}
      operation={send}
      onClose={props.close}
    >
      <Section purpose="form">
        <Choice<SafetyChoice>
          purpose="classification"
          label={<Trans>Block them or choose a report reason</Trans>}
          value={choice()}
          change={setChoice}
          options={[{ key: 'block', label: t`Block only` }, ...reasons()]}
        />
        <Narrative purpose="explanation">
          {blocking() ? (
            <Trans>
              Blocking ends your friendship and stops new requests and matches
              together. You can unblock later.
            </Trans>
          ) : (
            (matchReport()?.explanation ?? (
              <Trans>
                Only the review team sees your report. Reporting won’t block
                this player or automatically penalize them.
              </Trans>
            ))
          )}
        </Narrative>
      </Section>
    </Change>
  );
}
