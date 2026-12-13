import type {
  Client,
  ClientAppProps,
} from '@libs/app-root-client-ts/create-client';
import {
  ExternalJourney,
  SimulatedUser,
} from '@pkgs/ui-shell-client-ts/external-session';
import type { MemoryHistoryAdapter } from '@solidjs/router';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';
import type { HarnessBrowser } from './browser';

export function harnessActorApp(args: {
  readonly live: Client;
  readonly browser: HarnessBrowser;
  readonly environment: 'interactive' | 'simulation';
}): Component<ClientAppProps> {
  const App = args.live.App;
  return (props) => (
    <>
      <App embedded={props.embedded} history={props.history} />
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
}): () => JSX.Element {
  const App = harnessActorApp({ ...args, environment: 'simulation' });
  return () => (
    <SimulatedUser device={args.viewport} active={args.shortcutsActive()}>
      <App embedded history={args.history} />
    </SimulatedUser>
  );
}
