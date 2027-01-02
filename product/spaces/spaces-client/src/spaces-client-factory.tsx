import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import { useWaitForPaint } from '@platform/clock-client/use-wait-for-paint';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { SubClient } from '@product/app-module-client/client';
import { defineSubClient } from '@product/app-module-client/client';
import type { SpaceModeOutline } from '@product/spaces-shared/space-mode';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import type { JSX } from '@solidjs/web';
import { type Component, createSignal, onCleanup, Show } from 'solid-js';
import { type GameOutline, GameOutlinesContext } from './game-registry-source';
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
import { SpaceModeOutlinesContext } from './space-modes-provider';
import { preloadSpaceRoomComposer } from './space-room-composer';
import { SPACE_SCREEN } from './space-screen-module';
import { SpacesScreen } from './spaces-screen';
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

const NO_OUTLINES: readonly GameOutline[] = [];
const NO_MODE_OUTLINES: readonly SpaceModeOutline[] = [];

function createSpaceScreen(loadRegistry: () => Promise<unknown>) {
  const Screen = deferredComponent(SPACE_SCREEN.load);
  const games = deferredModule(() =>
    Promise.all([preloadSpaceRoomComposer(), loadRegistry()])
  );
  function SpaceBeforeGames(): JSX.Element {
    const waitForPaint = useWaitForPaint();
    const [failure, setFailure] = createSignal<{
      readonly error: unknown;
    } | null>(null);
    let left = false;
    let reported: unknown;
    onCleanup(() => {
      left = true;
    });
    const load = (): void => {
      void waitForPaint()
        .then((shown) => {
          if (!shown) return undefined;
          void prefetchSpaceConfirmationModals().catch(() => undefined);
          return games.load();
        })
        .catch((error: unknown) => {
          if (!left) setFailure({ error });
        });
    };
    load();
    const usable = (): boolean => {
      const failed = failure();
      if (failed === null) return true;
      if (failed !== reported) {
        reported = failed;
        throw failed.error;
      }
      load();
      return true;
    };
    const Ready = SPACE_SCREEN.peek()?.default ?? Screen;
    return (
      <Show when={usable()}>
        <Ready />
      </Show>
    );
  }
  return Object.assign(SpaceBeforeGames, { preload: Screen.preload });
}

export function buildSpacesSubClient<R>(options: {
  readonly registry: R;
  readonly loadRegistry: () => Promise<unknown>;
  readonly outlines?: readonly GameOutline[] | undefined;
  readonly modeOutlines?: readonly SpaceModeOutline[] | undefined;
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
          <GameOutlinesContext value={options.outlines ?? NO_OUTLINES}>
            <SpaceModeOutlinesContext
              value={options.modeOutlines ?? NO_MODE_OUTLINES}
            >
              <Provider registry={options.registry}>{props.children}</Provider>
            </SpaceModeOutlinesContext>
          </GameOutlinesContext>
        </SpaceDockReservationProvider>
      </SpaceAdmissionsInFlightContext>
    );
  }
  return defineSubClient({
    name: 'spaces',
    routes: [
      { path: '/', tab: true, component: SpacesScreen },
      { path: '/space/:id', presentation: 'modal', component: SpaceScreen },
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
