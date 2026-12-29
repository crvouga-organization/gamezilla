import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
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
import { createMemo, merge, Show } from 'solid-js';
import { ExportChoice } from './export-choice';
import { ExportDownload } from './export-download';
import type { PrivacyActionAccess } from './privacy-action-access';
import { formatPrivacyDay, timestampMs } from './privacy-dates';
import {
  type LegalObligation,
  PrivacyExplanation,
} from './privacy-explanation';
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
  /** Asks for a new export; rejects with `explained` when it knows why not. */
  readonly onRequestExport: () => Promise<void>;
  readonly onReviewReplaceExport: () => void;
  readonly onCancelReplaceExport: () => void;
  readonly onReviewDelete: () => void;
  readonly onCancelDelete: () => void;
  /** Deletes the account; rejects with `explained` when it knows why not. */
  readonly onConfirmDelete: () => Promise<void>;
};

function PrivacyExport(props: {
  readonly privacy: PrivacyScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.privacy.status === 'ready'}
      fallback={
        <Loading scope="section" caption={t`Loading your privacy settings…`} />
      }
    >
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
        <Trans>Account deletion receipt</Trans>
      </AccountTaskTitle>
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
    <Collection scope="directory" title={<Trans>Delete your account</Trans>}>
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

function PrivacySections(props: {
  readonly privacy: PrivacyScreenViewProps;
}): JSX.Element {
  return (
    <>
      <Collection scope="directory" title={<Trans>Export your data</Trans>}>
        <Task dataSet={{ testid: 'privacy-export-task' }}>
          <Narrative purpose="explanation">
            <Trans>
              A copy of your profile, friends, progress and preferences. It is
              ready within 24 hours of asking and can be downloaded for 7 days.
            </Trans>
          </Narrative>
          <PrivacyExport privacy={props.privacy} />
        </Task>
      </Collection>
      <Show when={props.privacy.status === 'ready'}>
        <DeletionSection privacy={props.privacy} />
        <PrivacyExplanation legal={legalObligationOf(props.privacy.row)} />
      </Show>
    </>
  );
}

function useStillBehindDialog(
  props: PrivacyScreenViewProps
): PrivacyScreenViewProps {
  const still = (read: () => PrivacyActionAccess) =>
    createMemo<PrivacyActionAccess>((shown) =>
      props.deletionConfirming && shown !== undefined ? shown : read()
    );
  const exportAccess = still(() => props.exportAccess);
  const deletionAccess = still(() => props.deletionAccess);
  return merge(props, {
    get exportAccess() {
      return exportAccess();
    },
    get deletionAccess() {
      return deletionAccess();
    },
  });
}

/**
 * `/profile/privacy` and `/profile/privacy/export/:accountId`,
 * presentational: what deletion means, the personal-data export (request,
 * progress, download or why not) and permanent deletion with its
 * confirmation and receipt. `PrivacyScreen` wires it to sync and permissions.
 */
export function PrivacyScreenView(props: PrivacyScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const page = useStillBehindDialog(props);
  return (
    <PrivacyScreenLayout>
      <Show
        when={props.deletionReceipt}
        fallback={<PrivacySections privacy={page} />}
      >
        {(receipt) => (
          <>
            <Collection scope="directory">
              <DeletionOutcome receipt={receipt()} />
            </Collection>
            <PrivacySections privacy={page} />
          </>
        )}
      </Show>
      <Change
        consequence="delete"
        visible={props.deletionConfirming}
        onClose={() => props.onCancelDelete()}
        title={t`Confirm permanent deletion`}
        message={t`This cannot be undone. Every device will be signed out. Your hosted spaces and future membership charges will end. If you have Plus, Plus ends at once: the remaining paid time and Plus credit are not refunded. Take an export first if you want a copy of your personal data.`}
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
    </PrivacyScreenLayout>
  );
}
