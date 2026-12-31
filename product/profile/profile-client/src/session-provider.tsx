import { deferredComponent } from '@platform/async-client/deferred-component';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { ProfileProvider } from './profile-provider';
import { SyncedGameSound } from './synced-game-sound';

const GlobalMenuIdentityLiveBridge = deferredComponent(
  () => import('./global-menu-identity-bridge'),
  'GlobalMenuIdentityLiveBridge',
  { fallback: () => null }
);

export default function ProfileSession(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const dbReady = useLocalDbReady();
  return (
    <ProfileProvider>
      <Show when={dbReady()}>
        <GlobalMenuIdentityLiveBridge>{null}</GlobalMenuIdentityLiveBridge>
      </Show>
      <SyncedGameSound>{props.children}</SyncedGameSound>
    </ProfileProvider>
  );
}
