import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSignOutModal } from '@product/auth-client/auth-modals-context';
import { reportQueue } from '@product/friends-shared/report-queue-query';
import { reviewReport } from '@product/friends-shared/report-review';
import {
  OBSERVATORY_PATH,
  PUZZLE_CATALOGUE_PATH,
} from '@product/observatory-shared/observatory-routes';
import { DecisionGate } from '@product/permissions-client/decision-gate';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import {
  membershipRulePreview,
  publishMembershipRules,
} from '@product/permissions-shared/manage-membership-rules';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show } from 'solid-js';
import {
  AdminDashboardScreenView,
  type AdminDashboardScreenViewProps,
  type ReportQueueRead,
  ReportQueueView,
  type ReportReview,
} from './admin-dashboard-screen-view';
import { MembershipRulesView } from './membership-rules-view';
import { observedRead } from './observed-read';
import { useOnlineNowGlance } from './use-online-now';

type DashboardTools = Pick<
  AdminDashboardScreenViewProps,
  'onObservatory' | 'onPuzzles' | 'onSignOut'
>;

function ObservedDashboard(props: {
  readonly tools: DashboardTools;
}): JSX.Element {
  const online = useOnlineNowGlance();
  return (
    <AdminDashboardScreenView
      reports={<ReportQueue />}
      membership={<MembershipRulesPanel />}
      online={online()}
      onObservatory={props.tools.onObservatory}
      onPuzzles={props.tools.onPuzzles}
      onSignOut={props.tools.onSignOut}
    />
  );
}

function AdminDashboardContent(): JSX.Element {
  const router = useRouter();
  const signOut = useSignOutModal();
  const observatory = useCan(PERMISSION.observatoryView);
  const puzzles = useCan(PERMISSION.puzzlesManage);
  const opener = (allowed: () => boolean, path: string) =>
    allowed() ? () => router.push(path) : undefined;
  const tools = (): DashboardTools => ({
    onObservatory: opener(observatory, OBSERVATORY_PATH),
    onPuzzles: opener(puzzles, PUZZLE_CATALOGUE_PATH),
    onSignOut: signOut.open,
  });
  return (
    <Show
      when={observatory()}
      fallback={
        <AdminDashboardScreenView
          reports={<ReportQueue />}
          membership={<MembershipRulesPanel />}
          onObservatory={tools().onObservatory}
          onPuzzles={tools().onPuzzles}
          onSignOut={tools().onSignOut}
        />
      }
    >
      <ObservedDashboard tools={tools()} />
    </Show>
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

export function MembershipRulesPanel(): JSX.Element {
  const engine = useSyncEngine();
  const client = useMutationClient();
  return (
    <MembershipRulesView
      observe={(target) => {
        const query = createQuery(membershipRulePreview, () => target);
        return createMemo(() => observedRead(query()));
      }}
      onRefresh={() => void engine.refreshQueries()}
      onPublish={async (args) => {
        const result = await client.mutate(publishMembershipRules, args);
        void engine.refreshQueries();
        if (!result.ok) throw new Error(result.failures[0]?.message);
      }}
    />
  );
}

function useReportDecision() {
  const engine = useSyncEngine();
  const client = useMutationClient();
  const [review, setReview] = createSignal<ReportReview | null>(null);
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

function useReportQueue(): () => ReportQueueRead {
  const query = createQuery(reportQueue, () => ({}));
  return createMemo<ReportQueueRead>(() => {
    const read = observedRead(query());
    if (read.failed) return { state: 'failed' };
    if (read.value === undefined) return { state: 'loading' };
    return { state: 'ready', reports: read.value.reports };
  });
}

/** The open player reports: reads them and applies a confirmed decision. */
export function ReportQueue(): JSX.Element {
  const engine = useSyncEngine();
  const read = useReportQueue();
  const { review, setReview, apply } = useReportDecision();
  return (
    <ReportQueueView
      read={read()}
      review={review()}
      onRefresh={() => void engine.refreshQueries()}
      onReview={setReview}
      onConfirm={apply}
      onCancel={() => setReview(null)}
    />
  );
}
