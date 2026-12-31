import { ExampleContext } from '@platform/ui-semantic-client/testing/examples';
import type { ComposedSubClients } from '@product/app-module-client/compose-client';
import type { JSX } from '@solidjs/web';
import { SpaceBarDestinations } from './app-bar-host';
import { AppCompositionProvider } from './app-subs-context';

function Passthrough(props: { children: JSX.Element }): JSX.Element {
  return props.children;
}

function notificationsClients(unread: number): ComposedSubClients {
  return {
    subNames: [],
    routes: [],
    tabs: [
      {
        name: 'notifications',
        href: '/notifications',
        order: 0,
        label: () => 'Notifications',
        destination: { inbox: () => () => unread },
        testID: 'tab-notifications',
        showInSpaceBar: true,
      },
    ],
    Chrome: Passthrough,
    Session: Passthrough,
    tabsDocks: [],
    tabsDockPlaces: [],
    useOwnName: () => () => '',
    prefetch: () => Promise.resolve(),
  };
}

function NotificationsComposition(props: {
  readonly unread: number;
  readonly children: JSX.Element;
}): JSX.Element {
  return (
    <AppCompositionProvider
      value={{
        clients: notificationsClients(props.unread),
        loadApp: () => Promise.reject(new Error('not loaded')),
      }}
    >
      {props.children}
    </AppCompositionProvider>
  );
}

export function StorySpaceBarDestinations(props: {
  readonly unread: number;
}): JSX.Element {
  return (
    <NotificationsComposition unread={props.unread}>
      <SpaceBarDestinations />
    </NotificationsComposition>
  );
}

export function SpaceBarDestinationsExample(props: {
  readonly unread?: number | undefined;
  onNavigate: (href: unknown) => void;
}): JSX.Element {
  return (
    <NotificationsComposition unread={props.unread ?? 0}>
      <ExampleContext subject="destination" navigate={props.onNavigate}>
        <SpaceBarDestinations />
      </ExampleContext>
    </NotificationsComposition>
  );
}
