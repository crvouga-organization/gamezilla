import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  AccountTaskTitle,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Loading,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import { ExportChoice } from './export-choice';
import { ExportDownload } from './export-download';
import type { PrivacyActionAccess } from './privacy-action-access';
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
  return (
    <Collection scope="directory">
      <Task dataSet={{ testid: 'privacy-export-task' }}>
        <Show
          when={props.privacy.download.kind !== 'ownerDenied'}
          fallback={<ExportDownload state={props.privacy.download} />}
        >
          <Narrative purpose="explanation">
            <Trans>
              A copy of your profile, friends, progress and preferences. It is
              ready within 24 hours of asking and can be downloaded for 7 days.
            </Trans>
          </Narrative>
          <Section purpose="chapter">
            <ExportChoice
              row={props.privacy.row}
              phase={props.privacy.exportPhase}
              access={props.privacy.exportAccess}
              denial={props.privacy.exportDenial}
              replacing={props.privacy.replacingExport}
              onRequest={props.privacy.onRequestExport}
              onReviewReplace={props.privacy.onReviewReplaceExport}
              onCancelReplace={props.privacy.onCancelReplaceExport}
            >
              <ExportDownload
                state={props.privacy.download}
                readyAt={props.privacy.row?.ready_at}
              />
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

function DeletionOutcome(props: {
  readonly receipt: DeletionReceipt;
}): JSX.Element {
  const { t } = useLingui();
  const { i18n } = useLinguiRuntime();
  const eraseBy = (): string => {
    const ms = timestampMs(props.receipt.eraseBy);
    return ms === null ? '' : formatPrivacyDay(ms, i18n().locale);
  };
  return (
    <Task dataSet={{ testid: 'privacy-deletion-receipt' }}>
      <AccountTaskTitle task="receipt">
        <Trans>Deletion confirmed</Trans>
      </AccountTaskTitle>
      <Narrative purpose="body" testId="privacy-deletion-outcome">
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

function DeletionSection(props: {
  readonly privacy: Pick<
    PrivacyScreenViewProps,
    'deletionAccess' | 'onReviewDelete' | 'deletionDenial'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection scope="directory">
      <Task dataSet={{ testid: 'privacy-deletion-task' }}>
        <Narrative purpose="explanation">
          <Trans>
            Account deletion is permanent. Take an export first if you want a
            copy of your personal data.
          </Trans>
        </Narrative>
        <Show when={props.privacy.deletionAccess.kind === 'allowed'}>
          <Section purpose="request">
            <Action
              scope="workflow"
              purpose="request-removal"
              label={t`Delete account`}
              run={() => props.privacy.onReviewDelete()}
              dataSet={{ testid: 'privacy-delete-review' }}
            />
          </Section>
        </Show>
        <Show
          when={
            props.privacy.deletionAccess.kind === 'denied'
              ? props.privacy.deletionAccess.denial
              : undefined
          }
        >
          {(denial) => <Restriction denial={denial()} scope="task" />}
        </Show>
        <Show when={props.privacy.deletionDenial}>
          {(denial) => <Restriction denial={denial()} scope="task" />}
        </Show>
      </Task>
    </Collection>
  );
}

function PrivacyContent(props: {
  readonly privacy: PrivacyScreenViewProps;
  readonly task: PrivacyTask;
}): JSX.Element {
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
        <DeletionSection privacy={props.privacy} />
        <PrivacyExplanation
          legal={legalObligationOf(props.privacy.row)}
          onNavigate={props.privacy.onNavigate}
        />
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
            {(receipt) => <DeletionOutcome receipt={receipt()} />}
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
        <PrivacyContent privacy={props} task={task()} />
      </Show>
      <Show when={props.task === 'delete'}>
        <Change
          consequence="delete"
          visible={props.deletionConfirming}
          onClose={() => props.onCancelDelete()}
          title={t`Confirm permanent deletion`}
          message={t`This cannot be undone. Every device will be signed out. Your hosted spaces and future subscription charges will end. Your subscription ends at once. The remaining paid time and subscription credit are not refunded. Take an export first if you want a copy of your personal data.`}
          operation={() => props.onConfirmDelete()}
          submitLabel={t`Delete account`}
          loadingLabel={t`Deleting…`}
          errorTitle={t`Couldn't delete your account`}
          errorBody={t`Nothing was deleted. Check your connection and try again.`}
          successTitle={t`Account deletion confirmed`}
          successBody={t`Ordinary personal data will be erased within 30 days.`}
          submitDataSet={{ testid: 'privacy-delete-confirm' }}
          dataSet={{ testid: 'privacy-delete-modal' }}
        />
      </Show>
    </PrivacyScreenLayout>
  );
}
