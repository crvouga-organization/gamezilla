import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import type { JSX } from '@solidjs/web';
import { createEffect, createSignal, Show } from 'solid-js';
import { LeaveSpaceModalProvider } from './leave-space-modal-provider';
import { AppSpaceRoomsProvider } from './space-rooms-provider';
import { StopSpaceModalProvider } from './stop-space-modal-provider';

const MeetHostedSpaces = deferredComponent(
  () => import('./meet-hosted-spaces'),
  'MeetHostedSpaces',
  { fallback: () => null }
);

const ReconcileStoppedOpenSessions = deferredComponent(
  () => import('./reconcile-stopped-open-sessions'),
  'ReconcileStoppedOpenSessions',
  { fallback: () => null }
);

const SpacePresenceProbe = deferredComponent(
  () => import('./space-presence-probe'),
  'SpacePresenceProbe',
  { fallback: () => null }
);

const SpaceGameSessionEffects = deferredComponent(
  () => import('./space-game-session-effects'),
  'SpaceGameSessionEffects',
  { fallback: () => null }
);

function BackgroundSpaceEffects(): JSX.Element {
  return (
    <>
      <ReconcileStoppedOpenSessions />
      <MeetHostedSpaces />
      <SpacePresenceProbe />
      <SpaceGameSessionEffects />
    </>
  );
}

export default function SpacesSession(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const engine = useSyncEngine();
  const dbReady = useLocalDbReady();
  const [effectsReady, setEffectsReady] = createSignal(false);
  createEffect(
    () => engine.paintReady() && dbReady(),
    (ready) => {
      if (ready && !effectsReady()) setEffectsReady(true);
    }
  );
  return (
    <AppSpaceRoomsProvider>
      <Show when={effectsReady()}>
        <BackgroundSpaceEffects />
      </Show>
      <StopSpaceModalProvider>
        <LeaveSpaceModalProvider>{props.children}</LeaveSpaceModalProvider>
      </StopSpaceModalProvider>
    </AppSpaceRoomsProvider>
  );
}
