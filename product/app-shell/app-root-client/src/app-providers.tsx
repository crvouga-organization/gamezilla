import { ActiveJourney } from '@platform/design-system-client/application-host';
import { OpeningStep } from '@product/ui-shell-client/opening';
import type { JSX } from '@solidjs/web';
import { AppAuthProvider } from './app-auth-provider';
import { AppInfrastructureProvider } from './app-infrastructure-provider';
import { AppLocalDatabaseProvider } from './app-local-database-provider';
import { AppServicesProvider } from './app-services-provider';
import { AppShellProvider } from './app-shell-provider';
import {
  type AppHostCapabilities,
  EmbeddedAppProvider,
  useAppHost,
} from './embedded-app-context';

function ActiveTasks(props: { children: JSX.Element }): JSX.Element {
  const host = useAppHost();
  return (
    <ActiveJourney history={host.documentHistory ? 'document' : 'local'}>
      {props.children}
    </ActiveJourney>
  );
}

export function AppProvidersOuter(props: {
  readonly children: JSX.Element;
  readonly embedded?: boolean | undefined;
  readonly host?: AppHostCapabilities | undefined;
}): JSX.Element {
  return (
    <EmbeddedAppProvider embedded={props.embedded ?? false} host={props.host}>
      <AppShellProvider>
        <AppInfrastructureProvider>
          <OpeningStep afterReveal>
            <AppAuthProvider>
              <AppServicesProvider>
                <ActiveTasks>{props.children}</ActiveTasks>
              </AppServicesProvider>
            </AppAuthProvider>
          </OpeningStep>
        </AppInfrastructureProvider>
      </AppShellProvider>
    </EmbeddedAppProvider>
  );
}

export function AppProvidersSession(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  return <AppLocalDatabaseProvider>{props.children}</AppLocalDatabaseProvider>;
}
