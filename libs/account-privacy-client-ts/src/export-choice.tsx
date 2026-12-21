import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useLingui as useLinguiRuntime } from '@pkgs/lingui-solid-client-ts/runtime';
import {
  Action,
  useOperation,
} from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Narrative } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import type { DenialView } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Alert, Restriction } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import type { PrivacyActionAccess } from './privacy-action-access';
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
}): JSX.Element {
  return (
    <>
      <Show
        when={
          props.choice.access.kind === 'allowed' ||
          props.request.phase() !== 'idle'
        }
      >
        <Section purpose="request">
          <Show
            when={props.choice.phase === 'readyToReplace'}
            fallback={
              <Action
                scope="workflow"
                purpose={
                  UNDERWAY.has(props.choice.phase) ? 'alternative' : 'primary'
                }
                operation={props.request}
                dataSet={{ testid: 'privacy-export-request' }}
              />
            }
          >
            <Action
              scope="workflow"
              purpose="alternative"
              label={props.label}
              run={() => props.choice.onReviewReplace()}
              dataSet={{ testid: 'privacy-export-request' }}
            />
          </Show>
        </Section>
      </Show>
      <Show
        when={
          props.choice.access.kind === 'denied'
            ? props.choice.access.denial
            : undefined
        }
      >
        {(denial) => <Restriction denial={denial()} scope="task" />}
      </Show>
    </>
  );
}

export function ExportChoice(props: ExportChoiceProps): JSX.Element {
  const { t } = useLingui();
  const label = (): string =>
    props.row?.export_status
      ? t`Request a new export`
      : t`Request personal-data export`;
  const request = useOperation({
    operation: () => props.onRequest(),
    get labels() {
      return {
        idle: label(),
        loading: t`Requesting…`,
        success: t`Export requested`,
        error: t`Couldn't request the export`,
      };
    },
  });
  return (
    <Section purpose="form">
      <ExportStatus row={props.row} phase={props.phase} />
      {props.children}
      <ExportRequestControl choice={props} request={request} label={label()} />
      <Show when={props.denial}>
        {(denial) => <Restriction denial={denial()} scope="task" />}
      </Show>
      <Change
        consequence="change"
        visible={props.replacing}
        onClose={() => props.onCancelReplace()}
        title={t`Replace your ready export?`}
        message={t`Asking again replaces the export that is ready now, and it can no longer be downloaded. Download it first if you want to keep it.`}
        operation={() => props.onRequest()}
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
