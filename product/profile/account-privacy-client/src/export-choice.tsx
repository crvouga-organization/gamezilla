import { createSteadyMemo } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import {
  Action,
  useOperation,
} from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Alert,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import { Change } from '@platform/ui-semantic-client/semantic-surface';

import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  createUniqueId,
  Show,
  untrack,
} from 'solid-js';
import type { PrivacyActionAccess } from './privacy-action-access';
import { createPrivacyConfirmation } from './privacy-confirmation';
import { exportReadyByMs, formatPrivacyMoment } from './privacy-dates';
import type { ExportPhase } from './privacy-export-state';
import type { AccountPrivacyRow } from './use-account-privacy';

function ExportStatus(props: {
  readonly row: AccountPrivacyRow | null;
  readonly phase: ExportPhase;
}): JSX.Element {
  const { t } = useLingui();
  const { i18n } = useLinguiRuntime();
  const readyBy = () => {
    const ms = exportReadyByMs(props.row?.requested_at);
    return ms === null ? '' : formatPrivacyMoment(ms, i18n().locale);
  };
  return (
    <>
      <Narrative purpose="explanation">
        <Trans>
          A copy of your profile, friends, progress and preferences. It is ready
          within 24 hours of asking and can be downloaded for 7 days.
        </Trans>
      </Narrative>
      <Show when={props.phase === 'preparing'}>
        <Narrative purpose="body" testId="privacy-export-preparing">
          <Trans>
            Your personal-data export is being prepared. It will be ready within
            24 hours of asking.
          </Trans>
        </Narrative>
        <Show when={readyBy()}>
          {(deadline) => (
            <Narrative purpose="explanation" testId="privacy-export-deadline">
              {t`Ready by ${deadline()}`}
            </Narrative>
          )}
        </Show>
      </Show>
      <Show when={props.phase === 'overdue'}>
        <Alert
          severity="warning"
          dataSet={{ testid: 'privacy-export-overdue' }}
        >
          {t`Your export is late: it was due by ${readyBy()}. You can ask again, which starts a new export.`}
        </Alert>
      </Show>
      <Show when={props.row?.export_status === 'ExportFailed'}>
        <Alert severity="error" dataSet={{ testid: 'privacy-export-failed' }}>
          <Trans>
            The export failed. You can ask again. No incomplete export is
            available.
          </Trans>
        </Alert>
      </Show>
    </>
  );
}

export type ExportChoiceProps = {
  /** The export's download area, shown between its status and asking again. */
  readonly children?: JSX.Element;
  readonly access: PrivacyActionAccess;
  readonly row: AccountPrivacyRow | null;
  readonly phase: ExportPhase;
  /** Why the last request was refused, with its way forward. */
  readonly denial?: DenialView | undefined;
  /** The replace-your-ready-export confirmation is open. */
  readonly replacing: boolean;
  /** Asks for a new export; rejects with `explained` when it knows why not. */
  readonly onRequest: () => Promise<void>;
  readonly onReviewReplace: () => void;
  readonly onCancelReplace: () => void;
};

const UNDERWAY: ReadonlySet<ExportPhase> = new Set<ExportPhase>([
  'preparing',
  'readyToReplace',
]);

function ExportRequestControl(props: {
  readonly choice: ExportChoiceProps;
  readonly request: ReturnType<typeof useOperation>;
  readonly label: string;
  readonly pending: boolean;
  readonly describedBy: string | undefined;
}): JSX.Element {
  return (
    <Section purpose="request">
      <Show
        when={!props.pending && props.choice.phase === 'readyToReplace'}
        fallback={
          <Action
            scope="workflow"
            purpose={
              UNDERWAY.has(props.choice.phase) ? 'alternative' : 'primary'
            }
            operation={props.request}
            describedBy={props.describedBy}
            disabled={props.pending}
            pending={props.pending && props.request.phase() !== 'loading'}
            dataSet={{ testid: 'privacy-export-request' }}
          />
        }
      >
        <Action
          scope="workflow"
          purpose="alternative"
          label={props.label}
          describedBy={props.describedBy}
          run={() => props.choice.onReviewReplace()}
          dataSet={{ testid: 'privacy-export-request' }}
        />
      </Show>
    </Section>
  );
}

function useReplacement(
  props: ExportChoiceProps,
  allowed: () => boolean,
  onReplaced: () => void
) {
  const { t } = useLingui();
  const file = createSteadyMemo(() => ({
    owner: props.row?.owner_id,
    requested: props.row?.requested_at,
    ready: props.row?.ready_at,
  }));
  const reviewed = createMemo(() => (props.replacing ? untrack(file) : null));
  return createPrivacyConfirmation({
    reviewing: () => props.replacing,
    allowed: () =>
      allowed() && props.phase === 'readyToReplace' && reviewed() === file(),
    cancel: () => props.onCancelReplace(),
    submit: async () => {
      await props.onRequest();
      onReplaced();
    },
    unavailable: () => t`Review the current export before replacing it.`,
  });
}

function useExportAction(props: ExportChoiceProps) {
  const { t } = useLingui();
  const label = (): string =>
    props.row?.export_status ? t`Request a new export` : t`Request data export`;
  const restriction = () =>
    props.access.kind === 'denied' ? props.access.denial : props.denial;
  const [requesting, setRequesting] = createSignal(false);
  const replacement = useReplacement(
    props,
    () => !restriction() && !requesting(),
    () => request.reset()
  );
  const pending = () => requesting() || replacement.pending();
  const request = useOperation({
    inlineError: true,
    operation: async () => {
      if (restriction() || pending() || props.phase === 'readyToReplace')
        return 'declined' as const;
      setRequesting(true);
      try {
        await props.onRequest();
      } catch (error) {
        if (props.denial) return 'handled' as const;
        throw error;
      } finally {
        setRequesting(false);
      }
      return undefined;
    },
    get labels() {
      return {
        idle: label(),
        loading: t`Requesting…`,
        success: t`Export requested`,
        error: t`Couldn't request the export. Check your connection and try again.`,
      };
    },
  });
  const failure = createMemo<string | undefined>((previous) =>
    request.phase() === 'loading' ? previous : request.failureMessage()
  );
  return { request, replacement, label, restriction, pending, failure };
}

function ExportRestriction(props: {
  readonly current: DenialView;
  readonly refused: DenialView | undefined;
}): JSX.Element {
  const earlier = () => {
    const previous = props.refused;
    if (!previous || previous.title === props.current.title) return;
    return previous;
  };
  return (
    <>
      <Restriction denial={props.current} scope="task" />
      <Show when={earlier()}>
        {(refusal) => (
          <Narrative purpose="explanation" dataSet={refusal().dataSet}>
            {refusal().title}
          </Narrative>
        )}
      </Show>
    </>
  );
}

export function ExportChoice(props: ExportChoiceProps): JSX.Element {
  const { t } = useLingui();
  const errorId = `export-error-${createUniqueId()}`;
  const { request, replacement, label, restriction, pending, failure } =
    useExportAction(props);
  return (
    <Section purpose="form">
      <Show when={restriction()}>
        {(denial) => (
          <ExportRestriction current={denial()} refused={props.denial} />
        )}
      </Show>
      <ExportStatus row={props.row} phase={props.phase} />
      {props.children}
      <Show when={!restriction() || pending()}>
        <ExportRequestControl
          choice={props}
          request={request}
          label={label()}
          pending={pending()}
          describedBy={failure() ? errorId : undefined}
        />
      </Show>
      <Show when={failure()}>
        {(message) => (
          <Narrative
            purpose="body"
            update="urgent"
            meaning="failure"
            id={errorId}
            testId="privacy-export-error"
          >
            {message()}
          </Narrative>
        )}
      </Show>
      <Change
        consequence="change"
        visible={replacement.visible()}
        onClose={replacement.close}
        title={t`Replace your ready export?`}
        message={t`Asking again replaces the export that is ready now, and it can no longer be downloaded. Download it first if you want to keep it.`}
        operation={replacement.submit}
        submitDisabled={replacement.pending()}
        submitLabel={t`Ask for a new export`}
        loadingLabel={t`Requesting…`}
        errorTitle={t`Couldn't ask for a new export`}
        errorBody={t`The export that is ready now is unchanged. Check your connection and try again.`}
        successTitle={t`New export requested`}
        successBody={t`It will be ready within 24 hours.`}
        submitDataSet={{ testid: 'privacy-export-replace-confirm' }}
        dataSet={{ testid: 'privacy-export-replace-modal' }}
      />
    </Section>
  );
}
