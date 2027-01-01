import { plural } from '@lingui/core/macro';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  type Continuation,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Field } from '@platform/ui-semantic-client/semantic-field';
import { useDeviceBack } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  type DenialView,
  Failure,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { Change, Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { ReportRow } from '@product/friends-shared/report-queue-query';
import { ADMINISTRATION_PATH } from '@product/observatory-shared/observatory-routes';

import type { JSX } from '@solidjs/web';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import { type OnlineNowGlance, useOnlineNowSummary } from './live-labels';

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
  readonly onRefresh: () => Promise<unknown>;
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
    cheating: () => t`Suspected cheating`,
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
  position: number;
  row: ReportRow;
  onReview: (review: ReportReview) => void;
}): JSX.Element {
  const labels = useReportLabels();
  const { t } = useLingui();
  const title = (decision: ReportDecision) =>
    labels.decision({ row: props.row, decision });
  const name = (decision: ReportDecision) =>
    t`${title(decision)}, report ${props.position}, ${labels.heading(props.row)}`;
  const review = (decision: ReportDecision) =>
    props.onReview({ row: props.row, decision });
  return (
    <>
      <Entry
        behavior="perform"
        title={title('dismiss')}
        name={name('dismiss')}
        run={() => review('dismiss')}
      />
      <Entry
        behavior="perform"
        title={title('restrict')}
        name={name('restrict')}
        run={() => review('restrict')}
      />
      <Entry
        behavior="perform"
        consequence="destructive"
        title={title('remove')}
        name={name('remove')}
        run={() => review('remove')}
      />
    </>
  );
}

function ReportChoices(props: {
  rows: readonly ReportRow[];
  select: (row: ReportRow, trigger: Continuation) => void;
}): JSX.Element {
  const { t } = useLingui();
  const labels = useReportLabels();
  const [expanded, setExpanded] = createSignal(false);
  const visible = () => (expanded() ? props.rows : props.rows.slice(0, 1));
  return (
    <For each={visible()} keyed={(row) => row.id}>
      {(row, index) => {
        const trigger = useContinuation();
        const title = () =>
          index() === 0 ? t`Review next` : t`Review report ${index() + 1}`;
        return (
          <Entry
            behavior="read"
            title={
              <Action
                purpose={index() === 0 ? 'primary' : 'alternative'}
                label={title()}
                name={t`${title()}, ${labels.heading(row())}`}
                opens="dialog"
                continuation={trigger}
                run={() => props.select(row(), trigger)}
              />
            }
            description={
              expanded() || props.rows.length === 1
                ? labels.heading(row())
                : undefined
            }
            secondaryAction={
              <Show when={index() === 0 && props.rows.length > 1}>
                <Action
                  purpose="support"
                  label={expanded() ? t`Hide list` : t`All reports`}
                  expanded={expanded()}
                  run={() => setExpanded((value) => !value)}
                />
              </Show>
            }
          />
        );
      }}
    </For>
  );
}

function ReportItem(props: {
  position: number;
  row: ReportRow;
  onReview: (review: ReportReview) => void;
}): JSX.Element {
  const { t } = useLingui();
  const labels = useReportLabels();
  const account = () => props.row.subject_id;
  return (
    <Section purpose="chapter">
      <Collection
        scope="topic"
        title={labels.heading(props.row)}
        summary={t`Reported account ${account()}`}
        note={<Trans>Reporters stay private.</Trans>}
      >
        <Entry
          behavior="read"
          title={props.row.evidence || t`Unnamed item`}
          description={
            props.row.detail ??
            (props.row.target_id !== account()
              ? t`Item ID ${props.row.target_id}`
              : undefined)
          }
        />
      </Collection>
      <Collection scope="topic" title={<Trans>Actions</Trans>}>
        <ReportDecisions
          position={props.position}
          row={props.row}
          onReview={props.onReview}
        />
      </Collection>
    </Section>
  );
}

function QueueStatus(props: {
  read: ReportQueueRead;
  refreshButton: Continuation;
  onRefresh: () => Promise<unknown>;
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
      : t`Oldest first.`;
  };
  return (
    <Entry
      behavior="read"
      title={title()}
      description={description()}
      secondaryAction={
        <Action
          purpose="support"
          task="refresh"
          label={t`Refresh`}
          name={t`Refresh reports`}
          continuation={props.refreshButton}
          run={() => props.onRefresh()}
        />
      }
      dataSet={{ testid: 'report-queue-status' }}
    />
  );
}

function ReportConfirmation(props: {
  review: ReportReview | null;
  current: boolean;
  onConfirm: () => Promise<void>;
  onSuccess: () => void;
  onCancel: () => void;
}): JSX.Element {
  const labels = useReportLabels();
  const { t } = useLingui();
  return (
    <Change
      consequence="destructive"
      dataSet={{ sensitive: 'true' }}
      visible={props.review !== null}
      title={props.review === null ? '' : labels.decision(props.review)}
      subject={
        props.current && props.review && labels.heading(props.review.row)
      }
      message={
        <Show
          when={props.current && props.review}
          fallback={t`This report is no longer available. Close and refresh.`}
        >
          {(review) => (
            <>
              {t`Reported account ${review().row.subject_id}.`}{' '}
              <Trans>
                This closes the report and clears its saved text. The player's
                block stays in place.
              </Trans>
            </>
          )}
        </Show>
      }
      submitLabel={
        props.review === null
          ? ''
          : props.review.decision === 'restrict'
            ? t`Pause for 7 days`
            : labels.decision(props.review)
      }
      loadingLabel={<Trans>Saving decision…</Trans>}
      successTitle={<Trans>Report closed</Trans>}
      errorTitle={<Trans>Couldn't close this report</Trans>}
      errorBody={
        <Trans>Someone else may have closed it. Refresh and try again.</Trans>
      }
      submitDisabled={!props.current}
      operation={async () => {
        if (!props.current) throw new Error('Report unavailable');
        await props.onConfirm();
      }}
      onSuccess={props.onSuccess}
      onClose={() => props.onCancel()}
    />
  );
}

function useReportSelection(props: ReportQueueViewProps) {
  const rows = () => (props.read.state === 'ready' ? props.read.reports : []);
  const current = (choice: ReportRow | undefined) =>
    rows().find(
      (row) => row.id === choice?.id && row.review_key === choice.review_key
    );
  const [selected, select] = createSignal<ReportRow | undefined>(current);
  const reviewing = () =>
    selected() !== undefined && selected() === current(props.review?.row);
  const position = () => rows().findIndex((row) => row === selected()) + 1;
  const refreshButton = useContinuation();
  let launcher: Continuation | undefined;
  const open = (row: ReportRow, trigger: Continuation) => {
    launcher = trigger;
    select(row);
  };
  const close = () => {
    if (!launcher) return;
    const returnTo = selected() ? launcher : refreshButton;
    select(undefined);
    returnTo.resume();
    launcher = undefined;
  };
  const cancel = () => {
    props.onCancel();
    if (!selected()) close();
  };
  useDeviceBack(
    () => (props.review ? cancel : selected() ? close : undefined),
    ADMINISTRATION_PATH
  );
  return {
    rows,
    selected,
    position,
    reviewing,
    open,
    close,
    cancel,
    refreshButton,
  };
}

export function ReportQueueView(props: ReportQueueViewProps): JSX.Element {
  const { t } = useLingui();
  const queue = useReportSelection(props);
  return (
    <>
      <Collection scope="topic" title={<Trans>Player reports</Trans>}>
        <Switch
          fallback={
            <>
              <QueueStatus
                read={props.read}
                refreshButton={queue.refreshButton}
                onRefresh={props.onRefresh}
              />
              <ReportChoices rows={queue.rows()} select={queue.open} />
            </>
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
      <Surface
        purpose="details"
        dataSet={{ sensitive: 'true' }}
        visible={queue.selected() !== undefined}
        title={t`Report ${queue.position()} of ${queue.rows().length}`}
        onClose={queue.close}
      >
        <Show when={queue.selected()}>
          {(row) => (
            <ReportItem
              position={queue.position()}
              row={row()}
              onReview={props.onReview}
            />
          )}
        </Show>
      </Surface>
      <ReportConfirmation
        review={props.review}
        current={queue.reviewing()}
        onConfirm={props.onConfirm}
        onSuccess={queue.close}
        onCancel={queue.cancel}
      />
    </>
  );
}

export type AdminDashboardScreenViewProps = {
  /** What is waiting for a decision (the player reports); leads the page. */
  readonly reports?: JSX.Element;
  readonly access?: JSX.Element;
  /** Who is online now, counted, beside the observatory's row when known. */
  readonly online?: OnlineNowGlance | undefined;
  /** Set when the person may not administer; replaces the dashboard. */
  readonly denial?: DenialView | undefined;
  /** Absent when the person may not open the observatory; hides its row. */
  readonly onObservatory?: (() => void) | undefined;
  /** Absent when the person may not manage puzzles; hides its row. */
  readonly onPuzzles?: (() => void) | undefined;
  readonly onSignOut: () => void;
};

function administrationTrail() {
  return [
    { name: <Trans>Spaces</Trans>, href: '/' },
    { name: <Trans>Administration</Trans> },
  ];
}

function AdminDenial(props: { denial: DenialView }): JSX.Element {
  return (
    <Page
      purpose="document"
      route="admin-denied"
      trail={administrationTrail()}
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
  const summary = useOnlineNowSummary();
  return (
    <Entry
      behavior="open"
      topic="connectivity"
      title={<Trans>User Observatory</Trans>}
      description={
        props.online?.state === 'ready'
          ? summary.sentence(props.online.tally)
          : t`See who is online and what they're doing`
      }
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
    </Collection>
  );
}

function ContentSection(props: { readonly open: () => void }): JSX.Element {
  return (
    <Collection scope="topic" title={<Trans>Game content</Trans>}>
      <Entry
        behavior="open"
        topic="puzzleCatalog"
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
  const { t } = useLingui();
  const observes = () => props.administration.onObservatory !== undefined;
  return (
    <Page
      purpose="settings"
      route="admin-dashboard"
      trail={administrationTrail()}
      actions={[
        {
          task: 'sign-out',
          label: t`Sign out`,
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
      {props.administration.access}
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

export function AccessTargetPicker(props: {
  inspect: (accountId: string | null) => void;
}): JSX.Element {
  const [account, setAccount] = createSignal('');
  const inspect = () => {
    const accountId = account().trim();
    if (accountId) props.inspect(accountId);
  };
  return (
    <Section purpose="form">
      <Field
        meaning="text"
        label={<Trans>Account ID</Trans>}
        limit={128}
        value={account()}
        onEdit={setAccount}
        onSubmit={inspect}
      />
      <Action
        purpose="alternative"
        label={<Trans>Inspect account</Trans>}
        disabled={!account().trim()}
        run={inspect}
      />
      <Action
        purpose="support"
        label={<Trans>Inspect global rules</Trans>}
        run={() => props.inspect(null)}
      />
    </Section>
  );
}
