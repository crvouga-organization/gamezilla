import type {
  Client,
  ClientAppProps,
} from '@product/app-root-client/create-client';
import type { AppHostCapabilities } from '@product/app-root-client/embedded-app-context';
import {
  ExternalJourney,
  SimulatedUser,
} from '@product/ui-shell-client/external-session';
import type { MemoryHistoryAdapter } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';
import type { HarnessBrowser } from './browser';

export function harnessActorApp(args: {
  readonly live: Client;
  readonly browser: HarnessBrowser;
  readonly environment: 'interactive' | 'simulation';
  readonly host?: Partial<AppHostCapabilities> | undefined;
}): Component<ClientAppProps> {
  const App = args.live.App;
  return (props) => (
    <>
      <App embedded={props.embedded} host={args.host} history={props.history} />
      <ExternalJourney browser={args.browser} environment={args.environment} />
    </>
  );
}

export function solidActorRoot(args: {
  readonly live: Client;
  readonly browser: HarnessBrowser;
  readonly history: MemoryHistoryAdapter;
  readonly viewport: { width: number; height: number };
  readonly shortcutsActive: () => boolean;
  readonly host: Partial<AppHostCapabilities> | undefined;
}): () => JSX.Element {
  const App = harnessActorApp({ ...args, environment: 'simulation' });
  return () => (
    <SimulatedUser
      device={args.viewport}
      active={args.shortcutsActive()}
      askBeforeLeaving={args.browser.askBeforeLeaving}
    >
      <App embedded history={args.history} />
    </SimulatedUser>
  );
}
