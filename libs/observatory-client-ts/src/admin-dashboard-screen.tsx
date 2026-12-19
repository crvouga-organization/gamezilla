import { useSignOutModal } from '@libs/auth-client-ts/auth-modals-context';
import {
  type ReportRow,
  reportQueue,
} from '@libs/friends-shared-ts/report-queue-query';
import { reviewReport } from '@libs/friends-shared-ts/report-review';
import {
  OBSERVATORY_PATH,
  PUZZLE_CATALOGUE_PATH,
  SYNTHETIC_USERS_PATH,
} from '@libs/observatory-shared-ts/observatory-routes';
import { DecisionGate } from '@libs/permissions-client-ts/decision-gate';
import { useCan, useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show } from 'solid-js';
import { AdminDashboardScreenView } from './admin-dashboard-screen-view';
import { observedRead } from './observed-read';

function AdminDashboardContent(): JSX.Element {
  const router = useRouter();
  const signOut = useSignOutModal();
  const observatory = useCan(PERMISSION.observatoryView);
  const population = useCan(PERMISSION.syntheticPopulationView);
  const puzzles = useCan(PERMISSION.puzzlesManage);
  const opener = (allowed: () => boolean, path: string) =>
    allowed() ? () => router.push(path) : undefined;
  return (
    <AdminDashboardScreenView
      reports={<ReportQueue />}
      onObservatory={opener(observatory, OBSERVATORY_PATH)}
      onPopulation={opener(population, SYNTHETIC_USERS_PATH)}
      onPuzzles={opener(puzzles, PUZZLE_CATALOGUE_PATH)}
      onSignOut={signOut.open}
    />
  );
}

/** `/admin`: the administration dashboard, for administrators only. */
export function AdminDashboardScreen(): JSX.Element {
  const decision = useDecision(PERMISSION.adminAccess);
  return (
    <DecisionGate
      decision={decision()}
      testId="administration-denied"
      denied={(denial) => (
        <AdminDashboardScreenView denial={denial} onSignOut={() => undefined} />
      )}
    >
      <AdminDashboardContent />
    </DecisionGate>
  );
}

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
function ReportItem(props: {
  row: ReportRow;
  select: (choice: Review) => void;
}) {
  const { t } = useLingui();
  const remove = () =>
    props.row.target_kind === 'profile'
      ? t`Reset username and avatar`
      : props.row.target_kind === 'space'
        ? t`Clear space name`
        : t`Withdraw publication`;
  const action = (decision: Review['decision'], label: string) => (
    <Entry
      behavior="perform"
      title={label}
      run={() => props.select({ row: props.row, decision, label })}
    />
  );
  return (
    <Collection
      scope="topic"
      title={`${props.row.target_kind} · ${props.row.reason}`}
      summary={props.row.subject_id}
    >
      <Entry
        behavior="read"
        title={props.row.evidence || t`Unnamed item`}
        description={props.row.detail ?? props.row.target_id}
      />
      {action('remove', remove())}
      {action(
        'restrict',
        t`Pause outgoing friend requests and recommendations for 7 days`
      )}
      {action('dismiss', t`Dismiss report`)}
    </Collection>
  );
}

export function ReportQueue() {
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
          {(row) => <ReportItem row={row} select={setReview} />}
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
