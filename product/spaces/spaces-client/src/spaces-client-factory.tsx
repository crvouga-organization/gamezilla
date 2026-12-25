import { deferredComponent } from '@platform/async-client/deferred-component';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { SubClient } from '@product/app-module-client/client';
import { defineSubClient } from '@product/app-module-client/client';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import type { Component } from 'solid-js';
import { prefetchHostingInviteModal } from './hosting-invite';
import { prefetchLeaveSpaceConfirmModal } from './leave-space-modal-provider';
import SessionProvider from './session-provider';
import {
  createSpaceAdmissionsInFlight,
  SpaceAdmissionsInFlightContext,
} from './space-admissions-in-flight';
import {
  SpaceDockPlace,
  SpaceDockReservationProvider,
} from './space-dock-reservation';
import { preloadSpaceRoomComposer } from './space-room-composer';
import { SPACE_SCREEN } from './space-screen-module';
import SpacesScreen from './spaces';
import { prefetchStopSpaceConfirmModal } from './stop-space-modal-provider';

const SpaceMiniplayer = deferredComponent(
  () => import('./space-miniplayer'),
  'SpaceMiniplayer',
  { fallback: () => null }
);

function spacesTabLabel(): string {
  const { t } = useLingui();
  return t`Spaces`;
}

function prefetchSpaceConfirmationModals(): Promise<void> {
  return Promise.all([
    prefetchStopSpaceConfirmModal(),
    prefetchLeaveSpaceConfirmModal(),
  ]).then(() => undefined);
}

function createSpaceScreen(loadRegistry: () => Promise<unknown>) {
  return deferredComponent(async () => {
    const [loaded] = await Promise.all([
      SPACE_SCREEN.load(),
      preloadSpaceRoomComposer(),
      loadRegistry(),
    ]);
    return loaded;
  });
}

export function buildSpacesSubClient<R>(options: {
  readonly registry: R;
  readonly loadRegistry: () => Promise<unknown>;
  readonly GamesProvider: Component<{
    readonly registry: R;
    readonly children: JSX.Element;
  }>;
}): SubClient {
  const SpaceScreen = createSpaceScreen(options.loadRegistry);
  function SpacesChrome(props: {
    readonly children: JSX.Element;
  }): JSX.Element {
    const admissions = createSpaceAdmissionsInFlight();
    const Provider = options.GamesProvider;
    return (
      <SpaceAdmissionsInFlightContext value={admissions}>
        <SpaceDockReservationProvider>
          <Provider registry={options.registry}>{props.children}</Provider>
        </SpaceDockReservationProvider>
      </SpaceAdmissionsInFlightContext>
    );
  }
  return defineSubClient({
    name: 'spaces',
    routes: [
      { path: '/', tab: true, component: SpacesScreen },
      { path: '/space/:id', component: SpaceScreen },
    ],
    tabs: [
      {
        name: 'Spaces',
        href: '/',
        alsoActiveUnder: ['/space'],
        order: 0,
        label: spacesTabLabel,
        destination: 'spaces',
        testID: Handles.tabSpaces,
      },
    ],
    chrome: SpacesChrome,
    session: SessionProvider,
    tabsDock: SpaceMiniplayer,
    tabsDockPlace: SpaceDockPlace,
    prefetch: () =>
      Promise.all([
        prefetchSpaceConfirmationModals(),
        prefetchHostingInviteModal(),
      ]).then(() => undefined),
  });
}
