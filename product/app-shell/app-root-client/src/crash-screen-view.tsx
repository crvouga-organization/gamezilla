import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Section,
  Supplementary,
} from '@platform/ui-semantic-client/semantic-section';
import { Failure } from '@platform/ui-semantic-client/semantic-state';

import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { CrashCopyButton } from './crash-copy-button';
import { ErrorDetails, ReportBugAction } from './recovery-support';
import type { UpdateState } from './use-game-update';

export type CrashScreenViewProps = {
  readonly recovery: 'retry' | 'reload';
  /** What broke, in plain text (no stack). */
  readonly message: string;
  /** Telemetry reference people and the team can match, once reported. */
  readonly reference?: string | undefined;
  /** The clipboard write is in flight; Copy error waits. */
  readonly copying: boolean;
  readonly updateState?: UpdateState;
  /** Re-render the crashed screen in place. */
  readonly onTryAgain: () => void;
  /** Leave the crashed screen for Spaces. */
  readonly onGoToSpaces: () => void;
  readonly onReload: () => void;
  readonly onCopy: () => void;
  /** Open a bug report: a crash is when a person most needs one. */
  readonly onReportBug: () => void;
};

export function useCrashTitle(): (
  recovery: CrashScreenViewProps['recovery']
) => string {
  const { t } = useLingui();
  return (recovery) =>
    recovery === 'reload'
      ? t`Couldn’t load this screen`
      : t`Something went wrong`;
}

function CrashOtherWaysOut(props: {
  readonly incident: CrashScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="responses">
      <Show when={props.incident.recovery === 'retry'}>
        <Action
          purpose="support"
          label={t`Reload app`}
          task="reload"
          run={() => props.incident.onReload()}
        />
      </Show>
      <ReportBugAction onReportBug={props.incident.onReportBug} />
    </Section>
  );
}

function CrashEvidence(props: {
  readonly incident: CrashScreenViewProps;
}): JSX.Element {
  return (
    <Supplementary subject="evidence">
      <Section purpose="description">
        <Show when={props.incident.reference}>
          {(reference) => (
            <Narrative purpose="incident">
              <Trans>Reference: {reference()}</Trans>
            </Narrative>
          )}
        </Show>
        <Section purpose="responses">
          <CrashCopyButton
            copying={props.incident.copying}
            onCopy={props.incident.onCopy}
          />
        </Section>
        <ErrorDetails message={props.incident.message} />
      </Section>
    </Supplementary>
  );
}

function useCrashBody(): (
  recovery: CrashScreenViewProps['recovery']
) => string {
  const { t } = useLingui();
  return (recovery) =>
    recovery === 'reload'
      ? t`Check your connection, then reload to get the current version. Anything already saved on this device is kept.`
      : t`This screen ran into a problem. Anything already saved on this device is kept.`;
}

/**
 * The root error boundary's recovery screen, presentational. The ways out come
 * first: Try again (or Reload app when the screen never downloaded) and Go to
 * Spaces, then reloading and sending feedback. What a helper needs sits under
 * a rule: the reference, Copy error and the error details behind a
 * disclosure. `CrashScreen` reports the error and copies.
 */
export function CrashScreenView(props: CrashScreenViewProps): JSX.Element {
  const { t } = useLingui();
  const title = useCrashTitle();
  const body = useCrashBody();
  const guidance = () => {
    if (props.updateState === 'updating')
      return t`Checking for an update before reloading…`;
    if (props.updateState === 'failed')
      return t`Couldn’t reload the app. Check your connection and try again, or go to Spaces.`;
    return body(props.recovery);
  };
  return (
    <Failure
      scope="application"
      cause="failure"
      title={title(props.recovery)}
      body={guidance()}
      retry={{
        label: props.recovery === 'reload' ? t`Reload app` : t`Try again`,
        onClick: () =>
          props.recovery === 'reload' ? props.onReload() : props.onTryAgain(),
      }}
      secondary={{
        label: t`Go to Spaces`,
        onClick: () => props.onGoToSpaces(),
      }}
      details={
        <>
          <CrashOtherWaysOut incident={props} />
          <CrashEvidence incident={props} />
        </>
      }
    />
  );
}
