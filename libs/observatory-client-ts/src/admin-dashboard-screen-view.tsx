import type { ReportRow } from '@libs/friends-shared-ts/report-queue-query';
import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import {
  type DenialView,
  Failure,
  Restriction,
  Subject,
} from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import type { OnlineNowGlance } from './live-labels';

type ReportDecision = 'remove' | 'restrict' | 'dismiss';

export type ReportReview = {
  readonly row: ReportRow;
  readonly decision: ReportDecision;
};

export type ReportQueueRead =
  | { readonly state: 'loading' }
  | { readonly state: 'failed' }
  | { readonly state: 'ready'; readonly reports: readonly ReportRow[] };

export type ReportQueueViewProps = {
  readonly read: ReportQueueRead;
  /** The decision waiting for confirmation; opens the confirmation. */
  readonly review: ReportReview | null;
  readonly onRefresh: () => void;
  readonly onReview: (review: ReportReview) => void;
  /** Applies the decision under review; rejects when it could not be saved. */
  readonly onConfirm: () => Promise<void>;
  readonly onCancel: () => void;
};

function useReportLabels() {
  const { t } = useLingui();
  const subjects: Record<ReportRow['target_kind'], () => string> = {
    profile: () => t`Profile`,
    space: () => t`Space name`,
    puzzle: () => t`Published puzzle`,
  };
  const reasons: Record<ReportRow['reason'], () => string> = {
    content: () => t`Inappropriate content`,
    harassment: () => t`Harassment`,
    spam: () => t`Spam`,
  };
  const removals: Record<ReportRow['target_kind'], () => string> = {
    profile: () => t`Reset username and avatar`,
    space: () => t`Clear space name`,
    puzzle: () => t`Withdraw publication`,
  };
  const decision = (review: ReportReview) => {
    if (review.decision === 'remove') return removals[review.row.target_kind]();
    return review.decision === 'restrict'
      ? t`Pause outgoing friend requests and recommendations for 7 days`
      : t`Dismiss report`;
  };
  const heading = (row: ReportRow) =>
    `${subjects[row.target_kind]()} · ${reasons[row.reason]()}`;
  return { decision, heading };
}

function ReportDecisions(props: {
  row: ReportRow;
  onReview: (review: ReportReview) => void;
}): JSX.Element {
  const labels = useReportLabels();
  const title = (decision: ReportDecision) =>
    labels.decision({ row: props.row, decision });
  const review = (decision: ReportDecision) =>
    props.onReview({ row: props.row, decision });
  return (
    <>
      <Entry
        behavior="perform"
        title={title('dismiss')}
        run={() => review('dismiss')}
      />
      <Entry
        behavior="perform"
        title={title('restrict')}
        run={() => review('restrict')}
      />
      <Entry
        behavior="perform"
        consequence="destructive"
        title={title('remove')}
        run={() => review('remove')}
      />
    </>
  );
}

function ReportItem(props: {
  row: ReportRow;
  onReview: (review: ReportReview) => void;
}): JSX.Element {
  const { t } = useLingui();
  const labels = useReportLabels();
  const account = () => props.row.subject_id;
  return (
    <Collection
      scope="topic"
      title={labels.heading(props.row)}
      summary={t`Reported account ${account()}`}
    >
      <Entry
        behavior="read"
        title={
          props.row.evidence && props.row.evidence.length > 0
            ? props.row.evidence
            : t`Unnamed item`
        }
        description={props.row.detail ?? props.row.target_id}
      />
      <ReportDecisions row={props.row} onReview={props.onReview} />
    </Collection>
  );
}

function QueueStatus(props: {
  read: ReportQueueRead;
  onRefresh: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const open = () =>
    props.read.state === 'ready' ? props.read.reports.length : 0;
  const title = () => {
    if (props.read.state === 'loading') return t`Checking reports…`;
    return open() === 0
      ? t`No open reports`
      : plural(open(), { one: '# open report', other: '# open reports' });
  };
  const description = () => {
    if (props.read.state === 'loading') return undefined;
    return open() === 0
      ? t`Reports from players appear here.`
      : t`Oldest first. Reporters stay private.`;
  };
  return (
    <Entry
      behavior="read"
      title={title()}
      description={description()}
      secondaryAction={
        <Action
          scope="item"
          purpose="support"
          task="refresh"
          label={t`Refresh`}
          name={t`Refresh reports`}
          run={() => props.onRefresh()}
        />
      }
      dataSet={{ testid: 'report-queue-status' }}
    />
  );
}

function ReportConfirmation(props: {
  review: ReportReview | null;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}): JSX.Element {
  const labels = useReportLabels();
  const { t } = useLingui();
  return (
    <Change
      consequence="destructive"
      visible={props.review !== null}
      title={props.review === null ? '' : labels.decision(props.review)}
      message={
        <Show when={props.review}>
          {(review) => (
            <>
              {t`Reported account ${review().row.subject_id}`}{' '}
              <Trans>
                This closes the report and clears its saved text. The player's
                block stays in place.
              </Trans>
            </>
          )}
        </Show>
      }
      submitLabel={<Trans>Confirm decision</Trans>}
      loadingLabel={<Trans>Saving decision…</Trans>}
      successTitle={<Trans>Report closed</Trans>}
      errorTitle={<Trans>Couldn't close this report</Trans>}
      errorBody={
        <Trans>Someone else may have closed it. Refresh and try again.</Trans>
      }
      operation={props.onConfirm}
      onClose={() => props.onCancel()}
    />
  );
}

/**
 * The open player reports, presentational: one status row says how many
 * are open (or that they are being checked) with Refresh beside it, then
 * each report as its own group — what was reported and why, the reported
 * text, and the three decisions ordered from mildest to strongest, the
 * removal marked destructive. Every decision asks for confirmation. A
 * failed read replaces the reports, so stale text never lingers.
 */
export function ReportQueueView(props: ReportQueueViewProps): JSX.Element {
  return (
    <>
      <Collection scope="topic" title={<Trans>Player reports</Trans>}>
        <Switch
          fallback={
            <QueueStatus read={props.read} onRefresh={props.onRefresh} />
          }
        >
          <Match when={props.read.state === 'failed'}>
            <Failure
              read="absent"
              scope="section"
              title={<Trans>Reports could not be loaded</Trans>}
              retry={() => props.onRefresh()}
            />
          </Match>
        </Switch>
      </Collection>
      <For each={props.read.state === 'ready' ? props.read.reports : []}>
        {(row) => <ReportItem row={row} onReview={props.onReview} />}
      </For>
      <ReportConfirmation
        review={props.review}
        onConfirm={props.onConfirm}
        onCancel={props.onCancel}
      />
    </>
  );
}

export type AdminDashboardScreenViewProps = {
  /** What is waiting for a decision (the player reports); leads the page. */
  readonly reports?: JSX.Element;
  /** Who is online now, counted, beside the observatory's row when known. */
  readonly online?: OnlineNowGlance | undefined;
  /** Set when the person may not administer; replaces the dashboard. */
  readonly denial?: DenialView | undefined;
  /** Absent when the person may not open the observatory; hides its row. */
  readonly onObservatory?: (() => void) | undefined;
  /** Absent when the person may not view the population; hides its row. */
  readonly onPopulation?: (() => void) | undefined;
  /** Absent when the person may not manage puzzles; hides its row. */
  readonly onPuzzles?: (() => void) | undefined;
  readonly onSignOut: () => void;
};

function AdminDenial(props: { denial: DenialView }): JSX.Element {
  return (
    <Page
      purpose="document"
      route="admin-denied"
      trail={[{ name: <Trans>Administration</Trans> }]}
    >
      <Restriction denial={props.denial} />
    </Page>
  );
}

function ObservatoryEntry(props: {
  readonly online: OnlineNowGlance | undefined;
  readonly open: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const description = () => {
    if (props.online?.state !== 'ready')
      return t`See who is online and watch a live session`;
    const total = props.online.tally.total;
    return t`${total} online now · See who and watch a live session`;
  };
  return (
    <Entry
      behavior="open"
      identity={<Subject subject="stats" />}
      title={<Trans>User Observatory</Trans>}
      description={description()}
      run={() => props.open()}
      dataSet={{ testid: 'administration-observatory' }}
    />
  );
}

function PeopleSection(props: {
  readonly administration: AdminDashboardScreenViewProps;
}): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>People and activity</Trans>}>
      <Show when={props.administration.onObservatory}>
        {(open) => (
          <ObservatoryEntry
            online={props.administration.online}
            open={() => open()()}
          />
        )}
      </Show>
      <Show when={props.administration.onPopulation}>
        {(open) => (
          <Entry
            behavior="open"
            identity={<Subject subject="automation" />}
            title={<Trans>Synthetic Population</Trans>}
            description={
              <Trans>
                Inspect users and workers, review events, and manage the
                population
              </Trans>
            }
            run={() => open()()}
          />
        )}
      </Show>
    </Collection>
  );
}

function ContentSection(props: { readonly open: () => void }): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>Game content</Trans>}>
      <Entry
        behavior="open"
        identity={<Subject subject="puzzle" />}
        title={<Trans>Puzzle catalogues</Trans>}
        description={
          <Trans>
            Choose a game, save its puzzle file and load its puzzles
          </Trans>
        }
        run={() => props.open()}
      />
    </Collection>
  );
}

function AdminDashboardMenu(props: {
  readonly administration: AdminDashboardScreenViewProps;
}): JSX.Element {
  const observes = () =>
    props.administration.onObservatory !== undefined ||
    props.administration.onPopulation !== undefined;
  return (
    <Page
      purpose="settings"
      route="admin-dashboard"
      trail={[{ name: <Trans>Administration</Trans> }]}
      actions={[
        {
          task: 'sign-out',
          label: <Trans>Sign out</Trans>,
          run: () => props.administration.onSignOut(),
        },
      ]}
    >
      {props.administration.reports}
      <Show when={observes()}>
        <PeopleSection administration={props.administration} />
      </Show>
      <Show when={props.administration.onPuzzles}>
        {(open) => <ContentSection open={() => open()()} />}
      </Show>
    </Page>
  );
}

/**
 * Home screen for signed-in administrators. What is waiting for a decision
 * (the player reports) leads; the tools follow, grouped, each row opening a
 * tool through its callback, with the count of who is online now beside
 * the User Observatory when it is known. A group with no tool the person
 * may open is left out. The Sign out action opens the account
 * confirmation. Its denied state replaces it.
 */
export function AdminDashboardScreenView(
  props: AdminDashboardScreenViewProps
): JSX.Element {
  return (
    <Show
      when={props.denial}
      fallback={<AdminDashboardMenu administration={props} />}
    >
      {(denial) => <AdminDenial denial={denial()} />}
    </Show>
  );
}
