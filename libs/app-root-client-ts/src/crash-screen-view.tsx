import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Details,
  Diagnostic,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Region,
  Section,
  Supplementary,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { CrashCopyButton } from './crash-copy-button';

export type CrashScreenViewProps = {
  readonly recovery: 'retry' | 'reload';
  /** What broke, in plain text (no stack). */
  readonly message: string;
  /** Telemetry reference people and the team can match, once reported. */
  readonly reference?: string | undefined;
  /** The clipboard write is in flight; Copy error waits. */
  readonly copying: boolean;
  /** Re-render the crashed screen in place. */
  readonly onTryAgain: () => void;
  /** Leave the crashed screen for Spaces. */
  readonly onGoToSpaces: () => void;
  readonly onReload: () => void;
  readonly onCopy: () => void;
  /** Open a bug report: a crash is when a person most needs one. */
  readonly onReportBug: () => void;
};

function CrashDetails(props: { readonly message: string }): JSX.Element {
  const { t } = useLingui();
  return (
    <Supplementary subject="evidence">
      <Details purpose="diagnostics" title={t`Error details`}>
        <Section purpose="diagnostics">
          <Region purpose="diagnostics" name={t`Error message`}>
            <Diagnostic context="details">{props.message}</Diagnostic>
          </Region>
        </Section>
      </Details>
    </Supplementary>
  );
}

export function useCrashTitle(): () => string {
  const { t } = useLingui();
  return () => t`Something went wrong`;
}

type CrashScreenDetailsProps = Pick<
  CrashScreenViewProps,
  | 'recovery'
  | 'message'
  | 'reference'
  | 'copying'
  | 'onReload'
  | 'onCopy'
  | 'onReportBug'
>;

function CrashScreenDetails(props: {
  readonly incident: CrashScreenDetailsProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.incident.reference}>
        {(reference) => (
          <Narrative purpose="incident">
            <Trans>Reference: {reference()}</Trans>
          </Narrative>
        )}
      </Show>
      <Section purpose="responses">
        <Show when={props.incident.recovery === 'retry'}>
          <Action
            purpose="support"
            label={t`Reload app`}
            task="reload"
            run={() => props.incident.onReload()}
          />
        </Show>
        <CrashCopyButton
          copying={props.incident.copying}
          onCopy={props.incident.onCopy}
        />
        <Action
          purpose="support"
          label={t`Send feedback`}
          task="report"
          run={() => props.incident.onReportBug()}
        />
      </Section>
      <CrashDetails message={props.incident.message} />
    </>
  );
}

/**
 * The root error boundary's recovery screen, presentational: what happened,
 * Try again / Go to Spaces, a reference, reload, copy and report a bug, and the error
 * details behind a disclosure. `CrashScreen` reports the error and copies.
 */
export function CrashScreenView(props: CrashScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const title = useCrashTitle();
  return (
    <Failure
      scope="application"
      cause="failure"
      title={title()}
      body={
        props.recovery === 'reload'
          ? t`This screen could not be downloaded. Check your connection, then reload the app to get the current version. Anything already saved on this device is kept.`
          : t`This screen ran into a problem. Anything already saved on this device is kept. Try again, or go to Spaces.`
      }
      retry={{
        label: props.recovery === 'reload' ? t`Reload app` : t`Try again`,
        onClick: () =>
          props.recovery === 'reload' ? props.onReload() : props.onTryAgain(),
      }}
      secondary={{
        label: t`Go to Spaces`,
        onClick: () => props.onGoToSpaces(),
      }}
      details={<CrashScreenDetails incident={props} />}
    />
  );
}
