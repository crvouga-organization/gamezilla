import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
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

function CrashHelp(props: {
  readonly incident: CrashScreenViewProps;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Section purpose="prompt">
        <ReportBugAction onReportBug={props.incident.onReportBug} />
      </Section>
      <Details purpose="alternatives" title={t`More help`}>
        <Show when={props.incident.recovery === 'retry'}>
          <Narrative purpose="overview">
            <Trans>If it happens again, reload the app.</Trans>
          </Narrative>
        </Show>
        <Section purpose="responses">
          <Show when={props.incident.recovery === 'retry'}>
            <Action
              purpose="support"
              label={t`Reload app`}
              task="reload"
              pending={props.incident.updateState === 'updating'}
              run={() => props.incident.onReload()}
            />
          </Show>
          <CrashCopyButton
            copying={props.incident.copying}
            onCopy={props.incident.onCopy}
          />
        </Section>
        <Show when={props.incident.reference}>
          {(reference) => (
            <Narrative purpose="incident">
              <Trans>Reference: {reference()}</Trans>
            </Narrative>
          )}
        </Show>
        <ErrorDetails message={props.incident.message} />
      </Details>
    </>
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
 * Recovery and feedback remain available when app providers fail. More help
 * holds the fallback reload and diagnostics. Only Error details reveals the
 * message. `CrashScreen` handles reporting and copying.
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
        busy: props.recovery === 'reload' && props.updateState === 'updating',
        onClick: () =>
          props.recovery === 'reload' ? props.onReload() : props.onTryAgain(),
      }}
      secondary={{
        label: t`Go to Spaces`,
        onClick: () => props.onGoToSpaces(),
      }}
      details={<CrashHelp incident={props} />}
    />
  );
}
