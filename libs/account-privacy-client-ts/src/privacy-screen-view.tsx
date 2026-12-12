import type { DenialView } from '@libs/permissions-client-ts/denial-surface-view';
import { DenialSurfaceView } from '@libs/permissions-client-ts/denial-surface-view';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useLingui as useLinguiRuntime } from '@pkgs/lingui-solid-client-ts/runtime';
import { Card } from '@pkgs/ui-root-client-ts/card';
import type { IconComponent } from '@pkgs/ui-root-client-ts/create-icon';
import {
  CircleCheckIcon,
  DatabaseIcon,
  Trash2Icon,
} from '@pkgs/ui-root-client-ts/icons';
import { Action } from '@pkgs/ui-root-client-ts/semantic-action';
import { Alert } from '@pkgs/ui-root-client-ts/semantic-alert';
import { Change } from '@pkgs/ui-root-client-ts/semantic-confirmation';
import { Heading, Narrative } from '@pkgs/ui-root-client-ts/semantic-content';
import { Loading } from '@pkgs/ui-root-client-ts/semantic-state';

import { StackHorizontal, StackVertical } from '@pkgs/ui-root-client-ts/stack';

import { dynamic, type JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ExportChoice } from './export-choice';
import { ExportDownload } from './export-download';
import type { PrivacyActionAccess } from './privacy-action-access';
import { formatPrivacyDay, timestampMs } from './privacy-dates';
import { PrivacyExplanation } from './privacy-explanation';
import type { ExportDownloadState, ExportPhase } from './privacy-export-state';
import { PrivacyScreenLayout } from './privacy-screen-layout';
import type { AccountPrivacyRow } from './use-account-privacy';

export type DeletionReceipt = {
  readonly eraseBy: string;
  readonly cancellationComplete: boolean;
};

export type PrivacyScreenViewProps = {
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
  /** Asks for a new export; rejects with the message the button shows. */
  readonly onRequestExport: () => Promise<void>;
  readonly onReviewReplaceExport: () => void;
  readonly onCancelReplaceExport: () => void;
  readonly onReviewDelete: () => void;
  readonly onCancelDelete: () => void;
  /** Deletes the account; rejects with the message the dialog shows. */
  readonly onConfirmDelete: () => Promise<void>;
};

function PrivacyExport(props: PrivacyScreenViewProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.status === 'ready'}
      fallback={
        <Loading scope="section" caption={t`Loading your privacy settings…`} />
      }
    >
      <StackVertical gap="lg">
        <ExportChoice
          row={props.row}
          phase={props.exportPhase}
          access={props.exportAccess}
          denial={props.exportDenial}
          replacing={props.replacingExport}
          onRequest={props.onRequestExport}
          onReviewReplace={props.onReviewReplaceExport}
          onCancelReplace={props.onCancelReplaceExport}
        />
        <ExportDownload state={props.download} />
      </StackVertical>
    </Show>
  );
}

function PrivacyLegalNotice(props: PrivacyScreenViewProps): JSX.Element {
  return (
    <Show when={props.row?.legal_purpose}>
      <Alert
        severity="neutral"
        dataSet={{ testid: 'privacy-legal-obligation' }}
      >
        {props.row?.legal_purpose}: {props.row?.legal_end_condition}
      </Alert>
    </Show>
  );
}

function TaskHeading(props: {
  readonly icon: IconComponent;
  readonly tone?: 'destructive' | 'success' | undefined;
  readonly children: JSX.Element;
}): JSX.Element {
  const TaskIcon = dynamic(() => props.icon);
  return (
    <StackHorizontal align="center" gap="sm">
      <TaskIcon size="md" tone={props.tone} />
      <Heading purpose="topic">{props.children}</Heading>
    </StackHorizontal>
  );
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
    <Card dataSet={{ testid: 'privacy-deletion-receipt' }}>
      <TaskHeading icon={CircleCheckIcon} tone="success">
        <Trans>Account deletion receipt</Trans>
      </TaskHeading>
      <Narrative purpose="body" testId="privacy-deletion-outcome">
        {t`Account deletion was confirmed. Ordinary personal-data erasure will complete by ${eraseBy()}.`}
      </Narrative>
      <Narrative purpose="explanation" testId="privacy-cancellation-outcome">
        <Show
          when={props.receipt.cancellationComplete}
          fallback={
            <Trans>
              Membership cancellation is still being completed. Nothing more is
              needed from you.
            </Trans>
          }
        >
          <Trans>Membership cancellation has completed.</Trans>
        </Show>
      </Narrative>
    </Card>
  );
}

function DeletionSection(props: PrivacyScreenViewProps): JSX.Element {
  const { t } = useLingui();
  return (
    <Card dataSet={{ testid: 'privacy-deletion-task' }}>
      <TaskHeading icon={Trash2Icon} tone="destructive">
        <Trans>Delete your account</Trans>
      </TaskHeading>
      <Narrative purpose="explanation">
        <Trans>
          Account deletion is permanent. Take an export first if you want a copy
          of your personal data.
        </Trans>
      </Narrative>
      <Show when={props.deletionAccess.kind === 'allowed'}>
        <Action
          scope="step"
          purpose="request-removal"
          label={t`Delete account`}
          run={() => props.onReviewDelete()}
          dataSet={{ testid: 'privacy-delete-review' }}
        />
      </Show>
      <Show
        when={
          props.deletionAccess.kind === 'denied'
            ? props.deletionAccess.denial
            : undefined
        }
      >
        {(denial) => <DenialSurfaceView denial={denial()} variant="compact" />}
      </Show>
      <Show when={props.deletionDenial}>
        {(denial) => <DenialSurfaceView denial={denial()} variant="compact" />}
      </Show>
    </Card>
  );
}

function PrivacySections(props: PrivacyScreenViewProps): JSX.Element {
  return (
    <>
      <Card dataSet={{ testid: 'privacy-export-task' }}>
        <TaskHeading icon={DatabaseIcon}>
          <Trans>Export your data</Trans>
        </TaskHeading>
        <Narrative purpose="explanation">
          <Trans>
            A copy of your profile, friends, progress and preferences
          </Trans>
        </Narrative>
        <PrivacyExport {...props} />
      </Card>
      <Show when={props.status === 'ready'}>
        <DeletionSection {...props} />
        <PrivacyExplanation legalNotice={<PrivacyLegalNotice {...props} />} />
      </Show>
    </>
  );
}

/**
 * `/profile/privacy` and `/profile/privacy/export/:accountId`,
 * presentational: what deletion means, the personal-data export (request,
 * progress, download or why not) and permanent deletion with its
 * confirmation and receipt. `PrivacyScreen` wires it to sync and permissions.
 */
export function PrivacyScreenView(props: PrivacyScreenViewProps): JSX.Element {
  const { t } = useLingui();
  return (
    <PrivacyScreenLayout>
      <StackVertical gap="2xl">
        <Show
          when={props.deletionReceipt}
          fallback={<PrivacySections {...props} />}
        >
          {(receipt) => (
            <>
              <DeletionOutcome receipt={receipt()} />
              <PrivacySections {...props} />
            </>
          )}
        </Show>
      </StackVertical>
      <Change
        consequence="delete"
        visible={props.deletionConfirming}
        onClose={() => props.onCancelDelete()}
        title={t`Permanently delete account?`}
        message={t`This cannot be undone. Every device will be signed out. Your hosted spaces and future membership charges will end. If you have Plus, Plus ends at once: the remaining paid time and Plus credit are not refunded. Take an export first if you want a copy of your personal data.`}
        operation={() => props.onConfirmDelete()}
        submitLabel={t`Confirm permanent deletion`}
        loadingLabel={t`Deleting…`}
        errorTitle={t`Couldn't delete your account`}
        successTitle={t`Account deletion confirmed`}
        successBody={t`Ordinary personal data will be erased within 30 days.`}
        submitDataSet={{ testid: 'privacy-delete-confirm' }}
        dataSet={{ testid: 'privacy-delete-modal' }}
      />
    </PrivacyScreenLayout>
  );
}
