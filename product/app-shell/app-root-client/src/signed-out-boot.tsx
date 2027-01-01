import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import { Failure } from '@platform/ui-semantic-client/semantic-state';
import { useClientEnv } from '@product/app-env-client/client-env-context';
import { useSignInModal } from '@product/auth-client/auth-modals-context';
import { SignInCapabilitiesProvider } from '@product/auth-client/sign-in-capabilities-context';
import { requestBugReport } from '@product/feedback-client/request-bug-report';
import { OpeningContent } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { BootLoadingShell } from './boot-loading-shell';
import { ReportBugAction } from './recovery-support';
import { type BootSignIn, EngineDialogs } from './sync-engine-ready-tree';

type RecoveryProps = {
  readonly failed: boolean;
  readonly onSigningIn: (open: boolean) => void;
};

function WaitingForGuest(props: RecoveryProps): JSX.Element {
  const { t } = useLingui();
  const env = useClientEnv();
  // A late open must not tear down the dialog in the middle of a sign-in.
  createSteadyEffect(useSignInModal().isOpen, (open) => {
    props.onSigningIn(open);
  });
  return (
    <Show when={props.failed} fallback={<BootLoadingShell />}>
      <Region purpose="recovery">
        <Failure
          scope="page"
          title={<Trans>Couldn’t open your saved data</Trans>}
          body={
            <Trans>
              Close any other tabs running this app, then reload to try again.
            </Trans>
          }
          retry={{ label: t`Reload app`, onClick: () => env.hardReload('/') }}
          details={
            <Section purpose="prompt">
              <ReportBugAction onReportBug={() => requestBugReport()} />
            </Section>
          }
        />
      </Region>
    </Show>
  );
}

/** The pool still has to drain the previous database before opening another. */
export function SignedOutBoot(
  props: RecoveryProps & { readonly signIn: BootSignIn }
): JSX.Element {
  const env = useClientEnv();
  return (
    <OpeningContent>
      <SignInCapabilitiesProvider
        value={{
          ...props.signIn.methods(),
          email: env.emailSignIn === true,
          ready: true,
          askServer: () => env.serverDemand?.need('sign-in'),
          copyAccountLink: () =>
            env.clipboard.writeText(
              new URL('/more/account', env.origin()).href
            ),
        }}
      >
        <EngineDialogs signIn={props.signIn} opening>
          <WaitingForGuest
            failed={props.failed}
            onSigningIn={props.onSigningIn}
          />
        </EngineDialogs>
      </SignInCapabilitiesProvider>
    </OpeningContent>
  );
}
