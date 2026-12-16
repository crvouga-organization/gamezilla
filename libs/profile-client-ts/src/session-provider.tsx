import { useLocalDbReady } from '@libs/app-env-client-ts/local-db-ready-context';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { ProfileProvider } from './profile-provider';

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
      {props.children}
    </ProfileProvider>
  );
}
