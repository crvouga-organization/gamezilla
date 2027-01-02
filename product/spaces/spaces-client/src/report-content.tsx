import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLogger } from '@platform/logger-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Options } from '@platform/ui-semantic-client/semantic-collection';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import { useCreateId } from '@platform/uuid-client/solid';
import { blockUserMutation } from '@product/friends-shared/block-user-mutation';
import type { ReportTarget } from '@product/friends-shared/report-target';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { createSignal, Show } from 'solid-js';

function useReportSubmission() {
  const client = useMutationClient();
  const id = useCreateId();

  const [selected, setSelected] = createSignal<{
    userId: string;
    target: ReportTarget;
  } | null>(null);
  const submit = async () => {
    const item = selected();
    if (!item) throw new Error('Choose an item to report');
    const result = await client.mutate(blockUserMutation, {
      ...item,
      report: 'content',
      blockId: id(),
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
  };
  return { selected, setSelected, submit };
}

function ReportChoice(props: {
  readonly target: ReportTarget;
  readonly spaceName?: string | undefined;
  readonly choose: () => void;
}) {
  const { t } = useLingui();
  const testId = () => `report-${props.target.kind}-${props.target.contentId}`;
  return (
    <Show
      when={props.target.kind === 'space'}
      fallback={
        <Action
          scope="item"
          purpose="alternative"
          opens="dialog"
          label={t`Report`}
          name={t`Report puzzle or pack`}
          run={props.choose}
          dataSet={{ testid: testId() }}
        />
      }
    >
      <Options
        scope="entry"
        name={
          props.spaceName
            ? t`More for ${props.spaceName}`
            : t`More for this space`
        }
        actions={[
          {
            task: 'report',
            label: t`Report`,
            run: props.choose,
            dataSet: { testid: testId() },
          },
        ]}
        dataSet={{ testid: `more-space-${props.target.contentId}` }}
      />
    </Show>
  );
}

export function ReportContent(props: {
  ownerId: string;
  target: ReportTarget;
  spaceName?: string;
}) {
  const allowed = useCan(PERMISSION.friendsUse);
  const engine = useSyncEngine();
  const logger = useLogger('report-content');
  const { selected, setSelected, submit } = useReportSubmission();
  return (
    <Show when={allowed() && props.ownerId.length > 0}>
      <ReportChoice
        target={props.target}
        spaceName={props.spaceName}
        choose={() =>
          setSelected({ userId: props.ownerId, target: props.target })
        }
      />
      <Change
        consequence="destructive"
        visible={selected() !== null}
        title={<Trans>Report this content and block its creator?</Trans>}
        message={
          <Trans>
            Only the review team sees the report. Blocking ends any friendship
            and prevents new friend requests.
          </Trans>
        }
        submitDataSet={{ testid: 'report-content-submit' }}
        cancelDataSet={{ testid: 'report-content-cancel' }}
        submitLabel={<Trans>Report and block</Trans>}
        loadingLabel={<Trans>Queuing report and block request…</Trans>}
        successTitle={<Trans>Report and block request queued</Trans>}
        errorTitle={<Trans>Couldn't report this content</Trans>}
        errorBody={
          <Trans>Try again, or block the player from their profile.</Trans>
        }
        operation={submit}
        onClose={() => setSelected(null)}
        onSuccess={() => {
          void engine.refreshQueries().catch(() => {
            logger.warn('Could not refresh content after blocking its owner');
          });
        }}
      />
    </Show>
  );
}
