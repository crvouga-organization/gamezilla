import { useClientEnv } from '@libs/app-env-client-ts/client-env-context';
import {
  ActiveJourney,
  AppPreferences,
} from '@pkgs/design-system-client-ts/application-host';
import type { JSX } from '@solidjs/web';
import { AppAuthProvider } from './app-auth-provider';
import { AppInfrastructureProvider } from './app-infrastructure-provider';
import { AppLocalDatabaseProvider } from './app-local-database-provider';
import { AppServicesProvider } from './app-services-provider';
import { AppShellProvider } from './app-shell-provider';
import {
  type AppHostCapabilities,
  BROWSER_APP_HOST,
  EMBEDDED_APP_HOST,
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
          <AppAuthProvider>
            <AppServicesProvider>
              <ActiveTasks>{props.children}</ActiveTasks>
            </AppServicesProvider>
          </AppAuthProvider>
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

/** Full stack (tests / hosts that do not need a paint split). */
export function AppProviders(props: {
  readonly children: JSX.Element;
  readonly embedded?: boolean | undefined;
  readonly host?: AppHostCapabilities | undefined;
}): JSX.Element {
  const env = useClientEnv();
  const host = (): AppHostCapabilities =>
    props.host ??
    (props.embedded === true ? EMBEDDED_APP_HOST : BROWSER_APP_HOST);
  return (
    <AppPreferences
      kv={env.kv}
      motion={env.motion}
      location={host().documentHistory ? 'application' : 'embedded'}
    >
      <AppProvidersOuter embedded={props.embedded} host={host()}>
        <AppProvidersSession>{props.children}</AppProvidersSession>
      </AppProvidersOuter>
    </AppPreferences>
  );
}
