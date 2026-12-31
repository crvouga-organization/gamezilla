import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLogger } from '@platform/logger-client/solid';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { Action } from '@platform/ui-semantic-client/semantic-action';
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

export function ReportContent(props: {
  ownerId: string;
  target: ReportTarget;
  spaceName?: string;
}) {
  const allowed = useCan(PERMISSION.friendsUse);
  const engine = useSyncEngine();
  const logger = useLogger('report-content');
  const { t } = useLingui();
  const { selected, setSelected, submit } = useReportSubmission();
  return (
    <Show when={allowed() && props.ownerId.length > 0}>
      <Action
        scope={props.target.kind === 'space' ? 'task' : 'item'}
        purpose={props.target.kind === 'space' ? 'support' : 'alternative'}
        opens="dialog"
        label={t`Report`}
        name={
          props.target.kind === 'space'
            ? props.spaceName
              ? t`Report ${props.spaceName}`
              : t`Report space`
            : t`Report puzzle or pack`
        }
        run={() => setSelected({ userId: props.ownerId, target: props.target })}
        dataSet={{
          testid: `report-${props.target.kind}-${props.target.contentId}`,
        }}
      />
      <Change
        consequence="destructive"
        visible={selected() !== null}
        title={<Trans>Report this content and block its creator?</Trans>}
        message={
          <Trans>
            We automatically check the reported item. Blocking ends any
            friendship and prevents new friend requests.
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
