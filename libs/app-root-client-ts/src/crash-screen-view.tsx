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
    <Details purpose="diagnostics" title={t`Error details`}>
      <Section purpose="diagnostics">
        <Region purpose="diagnostics" name={t`Error message`}>
          <Diagnostic context="details">{props.message}</Diagnostic>
        </Region>
      </Section>
    </Details>
  );
}

export function useCrashTitle(): (
  recovery: CrashScreenViewProps['recovery']
) => string {
  const { t } = useLingui();
  return (recovery) =>
    recovery === 'reload'
      ? t`Couldn’t load this screen`
      : t`Something went wrong`;
}

type CrashIncident = Pick<
  CrashScreenViewProps,
  | 'recovery'
  | 'message'
  | 'reference'
  | 'copying'
  | 'onReload'
  | 'onCopy'
  | 'onReportBug'
>;

function CrashOtherWaysOut(props: {
  readonly incident: CrashIncident;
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
      <Action
        purpose="support"
        label={t`Send feedback`}
        task="report"
        run={() => props.incident.onReportBug()}
      />
    </Section>
  );
}

function CrashEvidence(props: {
  readonly incident: CrashIncident;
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
        <CrashDetails message={props.incident.message} />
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
  return (
    <Failure
      scope="application"
      cause="failure"
      title={title(props.recovery)}
      body={body(props.recovery)}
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
