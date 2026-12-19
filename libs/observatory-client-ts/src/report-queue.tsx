import {
  type ReportRow,
  reportQueue,
  reviewReport,
} from '@libs/friends-shared-ts/report-review';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { observedRead } from './observed-read';

type Review = {
  row: ReportRow;
  decision: 'remove' | 'restrict' | 'dismiss';
  label: string;
};
function useReportDecision() {
  const engine = useSyncEngine();
  const client = useMutationClient();
  const [review, setReview] = createSignal<Review | null>(null);
  const apply = async () => {
    const choice = review();
    if (!choice) throw new Error('Choose a report');
    const result = await client.mutate(reviewReport, {
      reportId: choice.row.id,
      reviewKey: choice.row.review_key,
      decision: choice.decision,
    });
    if (!result.ok) throw new Error(result.failures[0]?.message);
    void engine.refreshQueries();
  };
  return { review, setReview, apply };
}
function useReportQueue() {
  const { t } = useLingui();
  const query = createQuery(reportQueue, () => ({}));
  const read = createMemo(() => observedRead(query()));
  const engine = useSyncEngine();

  const summary = () =>
    read().failed
      ? t`Reports unavailable. Refresh to retry.`
      : read().loading
        ? t`Checking reports…`
        : read().value?.reports.length
          ? t`Oldest open reports first. Reporters stay private.`
          : t`No open reports`;
  return { read, summary, engine };
}
export function ReportQueue() {
  const { t } = useLingui();
  const { read, summary, engine } = useReportQueue();
  const { review, setReview, apply } = useReportDecision();
  return (
    <>
      <Collection scope="topic" title={<Trans>Player reports</Trans>}>
        <Entry
          behavior="perform"
          title={<Trans>Refresh reports</Trans>}
          description={summary()}
          run={() => void engine.refreshQueries()}
        />
      </Collection>
      <Show when={!read().failed}>
        <For each={read().value?.reports}>
          {(row) => {
            const remove =
              row.target_kind === 'profile'
                ? t`Reset username and avatar`
                : row.target_kind === 'space'
                  ? t`Clear space name`
                  : t`Withdraw publication`;
            const restrict = t`Pause outgoing friend requests and recommendations for 7 days`;
            const dismiss = t`Dismiss report`;
            return (
              <Collection
                scope="topic"
                title={`${row.target_kind} · ${row.reason}`}
                summary={row.subject_id}
              >
                <Entry
                  behavior="read"
                  title={row.evidence || t`Unnamed item`}
                  description={row.detail ?? row.target_id}
                />
                <Entry
                  behavior="perform"
                  title={remove}
                  run={() =>
                    setReview({ row, decision: 'remove', label: remove })
                  }
                />
                <Entry
                  behavior="perform"
                  title={restrict}
                  run={() =>
                    setReview({ row, decision: 'restrict', label: restrict })
                  }
                />
                <Entry
                  behavior="perform"
                  title={dismiss}
                  run={() =>
                    setReview({ row, decision: 'dismiss', label: dismiss })
                  }
                />
              </Collection>
            );
          }}
        </For>
      </Show>
      <Change
        consequence="destructive"
        visible={review() !== null}
        title={review()?.label ?? ''}
        message={
          <Trans>
            This closes the report and clears its saved text. The player's block
            stays in place.
          </Trans>
        }
        submitLabel={<Trans>Confirm decision</Trans>}
        loadingLabel={<Trans>Saving decision…</Trans>}
        successTitle={<Trans>Report closed</Trans>}
        errorTitle={
          <Trans>Could not close this report. Refresh and try again.</Trans>
        }
        operation={apply}
        onClose={() => setReview(null)}
      />
    </>
  );
}
