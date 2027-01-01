import {
  afterPaint,
  useOptionalFramePort,
  useTimers,
} from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  AccountTaskTitle,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { commitNavigation } from '@platform/ui-semantic-client/semantic-navigation';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createUniqueId, Match, Show, Switch } from 'solid-js';
import { ExportChoice } from './export-choice';
import { ExportDownload } from './export-download';
import type { PrivacyActionAccess } from './privacy-action-access';
import { createPrivacyConfirmation } from './privacy-confirmation';
import { formatPrivacyDay, timestampMs } from './privacy-dates';
import {
  type LegalObligation,
  PrivacyExplanation,
} from './privacy-explanation';
import type { ExportDownloadState, ExportPhase } from './privacy-export-state';
import type { PrivacyTask } from './privacy-route';
import { PrivacyScreenLayout } from './privacy-screen-layout';
import type { AccountPrivacyRow } from './use-account-privacy';

export type DeletionReceipt = {
  readonly eraseBy: string;
  readonly cancellationComplete: boolean;
};

export type PrivacyScreenViewProps = {
  readonly task: PrivacyTask;
  readonly fromAccount?: boolean | undefined;
  readonly onNavigate: (href: string) => void;
  /** Whether the privacy row is still being read. */
  readonly status: 'loading' | 'ready';
  /** The caller's privacy row, `null` when there is none. */
  readonly row: AccountPrivacyRow | null;
  readonly exportPhase: ExportPhase;
  readonly exportAccess: PrivacyActionAccess;
  readonly deletionAccess: PrivacyActionAccess;
  /** Why the last export request was refused, with its way forward. */
  readonly exportDenial?: DenialView | undefined;
  /** The replace-your-ready-export confirmation is open. */
  readonly replacingExport: boolean;
  readonly download: ExportDownloadState;
  /** The permanent-deletion confirmation is open. */
  readonly deletionConfirming: boolean;
  /** The device still has an unanswered confirmation, even after reopening. */
  readonly deletionPending?: boolean | undefined;
  readonly deletionFailure?: string | undefined;
  /** Why deletion was refused (e.g. a recent proof is required). */
  readonly deletionDenial?: DenialView | undefined;
  readonly deletionReceipt: DeletionReceipt | null;
  /** Asks for a new export; rejects with `explained` when it knows why not. */
  readonly onRequestExport: () => Promise<void>;
  readonly onReviewReplaceExport: () => void;
  readonly onCancelReplaceExport: () => void;
  readonly onReviewDelete: () => void;
  readonly onCancelDelete: () => void;
  /** Deletes the account; rejects with `explained` when it knows why not. */
  readonly onConfirmDelete: () => Promise<void>;
};

function PrivacyDirectory(props: {
  readonly hasReceipt: boolean;
  readonly onNavigate: (href: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Collection scope="topic" title={<Trans>Your data</Trans>}>
        <Entry
          behavior="visit"
          topic="exportData"
          title={t`Export your data`}
          description={t`Request a copy or download a ready export`}
          href="/profile/privacy?task=export"
          navigate={props.onNavigate}
          dataSet={{ testid: 'privacy-open-export' }}
        />
        <Show when={props.hasReceipt}>
          <Entry
            behavior="visit"
            topic="source"
            title={t`Account deletion receipt`}
            description={t`Review the last deletion confirmed on this device`}
            href="/profile/privacy?task=receipt"
            navigate={props.onNavigate}
            dataSet={{ testid: 'privacy-open-receipt' }}
          />
        </Show>
      </Collection>
      <Collection
        scope="topic"
        title={<Trans>Danger zone</Trans>}
        summary={<Trans>Review what will be removed before you confirm</Trans>}
      >
        <Entry
          behavior="visit"
          topic="deleteAccount"
          consequence="destructive"
          title={t`Delete account`}
          href="/profile/privacy?task=delete"
          navigate={props.onNavigate}
          dataSet={{ testid: 'privacy-open-delete' }}
        />
      </Collection>
    </>
  );
}

function PrivacyExport(props: {
  readonly privacy: PrivacyScreenViewProps;
}): JSX.Element {
  const access = () => {
    const { exportAccess, download } = props.privacy;
    return exportAccess.kind === 'allowed' && download.kind === 'denied'
      ? download
      : exportAccess;
  };
  const showDownload = () =>
    props.privacy.download.kind === 'expired' ||
    (access().kind === 'allowed' && !props.privacy.exportDenial);
  return (
    <Collection scope="directory">
      <Task dataSet={{ testid: 'privacy-export-task' }}>
        <Show
          when={props.privacy.download.kind !== 'ownerDenied'}
          fallback={<ExportDownload state={props.privacy.download} />}
        >
          <Section purpose="chapter">
            <ExportChoice
              row={props.privacy.row}
              phase={props.privacy.exportPhase}
              access={access()}
              denial={props.privacy.exportDenial}
              replacing={props.privacy.replacingExport}
              onRequest={props.privacy.onRequestExport}
              onReviewReplace={props.privacy.onReviewReplaceExport}
              onCancelReplace={props.privacy.onCancelReplaceExport}
            >
              <Show when={showDownload()}>
                <ExportDownload
                  state={props.privacy.download}
                  readyAt={props.privacy.row?.ready_at}
                />
              </Show>
            </ExportChoice>
          </Section>
        </Show>
      </Task>
    </Collection>
  );
}

function legalObligationOf(
  row: PrivacyScreenViewProps['row']
): LegalObligation | null {
  return row?.legal_purpose
    ? { purpose: row.legal_purpose, endCondition: row.legal_end_condition }
    : null;
}

function useReceiptHeading(ready: () => boolean) {
  const id = `receipt-title-${createUniqueId()}`;
  const active = useScreenActive();
  const frame = useOptionalFramePort();
  const timers = useTimers();
  const restore = () => {
    if (!ready() || !active()) return;
    const heading = document
      .getElementById(id)
      ?.closest<HTMLElement>('h2, h3, h4');
    if (!heading) return;
    commitNavigation(
      'within-page',
      () => {
        heading.tabIndex = -1;
      },
      { replacement: heading, restoreTo: heading }
    );
  };
  createSteadyEffect(
    () => ready() && active(),
    (shown) => {
      if (!shown) return;
      return afterPaint(frame, timers, () => queueMicrotask(restore));
    }
  );
  return id;
}

function DeletionOutcome(props: {
  readonly receipt: DeletionReceipt;
  readonly confirming: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const { i18n } = useLinguiRuntime();
  const title = useReceiptHeading(() => !props.confirming);
  const eraseBy = (): string => {
    const ms = timestampMs(props.receipt.eraseBy);
    return ms === null ? '' : formatPrivacyDay(ms, i18n().locale);
  };
  return (
    <Task dataSet={{ testid: 'privacy-deletion-receipt' }}>
      <AccountTaskTitle task="receipt">
        <Phrase purpose="name" id={title}>
          <Trans>Deletion confirmed</Trans>
        </Phrase>
      </AccountTaskTitle>
      <Narrative
        purpose="body"
        update="event"
        testId="privacy-deletion-outcome"
      >
        {t`Account deletion was confirmed. Ordinary personal-data erasure will complete by ${eraseBy()}.`}
      </Narrative>
      <Narrative purpose="explanation" testId="privacy-cancellation-outcome">
        <Show
          when={props.receipt.cancellationComplete}
          fallback={
            <Trans>
              Subscription cancellation is still being completed. Nothing more
              is needed from you.
            </Trans>
          }
        >
          <Trans>Subscription cancellation has completed.</Trans>
        </Show>
      </Narrative>
    </Task>
  );
}

function deletionRestriction(
  privacy: Pick<PrivacyScreenViewProps, 'deletionAccess' | 'deletionDenial'>
) {
  return privacy.deletionAccess.kind === 'denied'
    ? privacy.deletionAccess.denial
    : privacy.deletionDenial;
}

function PendingDeletion(): JSX.Element {
  return (
    <Narrative purpose="body" update="event" testId="privacy-delete-pending">
      <Trans>
        Account deletion is not confirmed yet. This device will retry
        automatically when it can connect. Closing this screen does not cancel
        your request.
      </Trans>
    </Narrative>
  );
}

function DeletionSection(props: {
  readonly privacy: Pick<
    PrivacyScreenViewProps,
    'deletionAccess' | 'onReviewDelete' | 'deletionDenial' | 'deletionFailure'
  >;
  readonly pending: boolean;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="directory">
      <Task dataSet={{ testid: 'privacy-deletion-task' }}>
        <Show when={!props.pending} fallback={<PendingDeletion />}>
          <Show when={props.privacy.deletionFailure}>
            {(failure) => (
              <Narrative
                purpose="body"
                update="urgent"
                testId="privacy-delete-failed"
              >
                {failure()}
              </Narrative>
            )}
          </Show>
          <Show when={deletionRestriction(props.privacy)}>
            {(denial) => <Restriction denial={denial()} scope="task" />}
          </Show>
          <Narrative purpose="explanation">
            <Trans>
              Account deletion is permanent. Take an export first if you want a
              copy of your personal data.
            </Trans>
          </Narrative>
        </Show>
        <Show when={!deletionRestriction(props.privacy) || props.pending}>
          <Section purpose="request">
            <Action
              scope="workflow"
              purpose="request-removal"
              label={t`Delete account`}
              pending={props.pending}
              pendingLabel={t`Waiting for confirmation…`}
              run={() => props.privacy.onReviewDelete()}
              dataSet={{ testid: 'privacy-delete-review' }}
            />
          </Section>
        </Show>
      </Task>
    </Collection>
  );
}

function PrivacyContent(props: {
  readonly privacy: PrivacyScreenViewProps;
  readonly task: PrivacyTask;
  readonly deletion: ReturnType<typeof createPrivacyConfirmation>;
}): JSX.Element {
  const pending = () =>
    props.deletion.pending() || props.privacy.deletionPending === true;
  return (
    <Switch>
      <Match when={props.task === 'privacy'}>
        <PrivacyDirectory
          hasReceipt={props.privacy.deletionReceipt !== null}
          onNavigate={props.privacy.onNavigate}
        />
      </Match>
      <Match when={props.task === 'export'}>
        <PrivacyExport privacy={props.privacy} />
      </Match>
      <Match when={props.task === 'delete'}>
        <DeletionSection privacy={props.privacy} pending={pending()} />
        <Show when={!pending()}>
          <PrivacyExplanation
            legal={legalObligationOf(props.privacy.row)}
            onNavigate={props.privacy.onNavigate}
          />
        </Show>
      </Match>
      <Match when={props.task === 'receipt'}>
        <Collection scope="directory">
          <Show
            when={props.privacy.deletionReceipt}
            fallback={
              <Narrative purpose="explanation">
                <Trans>No deletion receipt is available on this device.</Trans>
              </Narrative>
            }
          >
            {(receipt) => (
              <DeletionOutcome
                receipt={receipt()}
                confirming={props.deletion.visible()}
              />
            )}
          </Show>
        </Collection>
      </Match>
    </Switch>
  );
}

/** A receipt replaces the deletion review. Keep an in-flight confirmation
 * mounted through the transition so its success message can be dismissed. */
export function PrivacyScreenView(props: PrivacyScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const task = (): PrivacyTask =>
    props.task === 'delete' && props.deletionReceipt ? 'receipt' : props.task;
  const deletion = createPrivacyConfirmation({
    reviewing: () => props.task === 'delete' && props.deletionConfirming,
    allowed: () =>
      task() === 'delete' &&
      props.status === 'ready' &&
      !props.deletionPending &&
      !deletionRestriction(props),
    cancel: () => props.onCancelDelete(),
    submit: () => props.onConfirmDelete(),
    unavailable: () =>
      t`Account deletion was not confirmed. Nothing was deleted.`,
  });
  return (
    <PrivacyScreenLayout task={task()} fromAccount={props.fromAccount}>
      <Show
        when={
          props.status === 'ready' ||
          (task() === 'receipt' && props.deletionReceipt)
        }
        fallback={
          <Loading
            scope="section"
            caption={t`Loading your privacy settings…`}
          />
        }
      >
        <PrivacyContent privacy={props} task={task()} deletion={deletion} />
      </Show>
      <Show when={props.task === 'delete'}>
        <Change
          consequence="delete"
          visible={deletion.visible()}
          onClose={deletion.close}
          title={t`Confirm permanent deletion`}
          message={t`This cannot be undone. Every device will be signed out. Your hosted spaces and future subscription charges end. Your subscription ends at once. The remaining paid time and subscription credit are not refunded. Export first to keep a copy.`}
          operation={deletion.submit}
          submitDisabled={deletion.pending()}
          submitLabel={t`Delete account`}
          loadingLabel={t`Deleting…`}
          errorTitle={t`Deletion not confirmed`}
          errorBody={t`We couldn’t confirm deletion. Check your connection and review the status before trying again.`}
          successTitle={t`Account deletion confirmed`}
          successBody={t`Ordinary personal data will be erased within 30 days.`}
          submitDataSet={{ testid: 'privacy-delete-confirm' }}
          dataSet={{ testid: 'privacy-delete-modal' }}
        />
      </Show>
    </PrivacyScreenLayout>
  );
}
