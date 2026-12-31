import { deferredComponent } from '@platform/async-client/deferred-component';
import { MasterSoundSettings } from '@platform/sounds-client/master-settings';
import { useLocalDbReady } from '@product/app-env-client/local-db-ready-context';
import { LanguagePreferenceSlot } from '@product/app-module-client/client';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { ProfileProvider } from './profile-provider';

const SyncedGameSound = deferredComponent(
  () => import('./synced-game-sound'),
  'SyncedGameSound',
  { fallback: () => null }
);

const LanguagePreference = deferredComponent(
  () => import('./profile-language'),
  { fallback: () => null }
);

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
      <LanguagePreferenceSlot value={LanguagePreference}>
        <MasterSoundSettings sync={SyncedGameSound}>
          {props.children}
        </MasterSoundSettings>
      </LanguagePreferenceSlot>
    </ProfileProvider>
  );
}
