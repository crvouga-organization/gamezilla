import { deferredComponent } from '@platform/async-client/deferred-component';
import { useLingui } from '@platform/lingui-solid-client/macro';
import {
  defineSubClient,
  type SubRoute,
} from '@product/app-module-client/client';
import { OpeningHandles as Handles } from '@product/test-ids-shared/opening-handles';
import { ProfileScreenSlotsProvider } from './profile-screen-slots';
import SessionProvider from './session-provider';
import { useOwnName } from './use-own-name';

function profileTabLabel(): string {
  const { t } = useLingui();
  return t`Profile`;
}

const ProfileScreen = deferredComponent(
  () => import('./profile-screen'),
  'ProfileScreen'
);
const ProfileEditScreen = deferredComponent(() => import('./profile-edit'));
const ProfileDetailsScreen = deferredComponent(
  () => import('./profile-details-screen'),
  'ProfileDetailsScreen'
);
const SocialPrivacyScreen = deferredComponent(
  () => import('./social-privacy-screen'),
  'SocialPrivacyScreen'
);
const ProfileHandleScreen = deferredComponent(() => import('./profile-handle'));
const ProfileAvatarScreen = deferredComponent(() => import('./profile-avatar'));

export const PROFILE_CLIENT = defineSubClient({
  name: 'profile',
  routes: [
    { path: '/profile', tab: true, component: ProfileScreen },
    { path: '/profile/edit', component: ProfileEditScreen },
    { path: '/profile/details', component: ProfileDetailsScreen },
    { path: '/profile/social-privacy', component: SocialPrivacyScreen },
    { path: '/profile/handle', component: ProfileHandleScreen },
    { path: '/profile/avatar', component: ProfileAvatarScreen },
  ],
  tabs: [
    {
      name: 'ProfileTab',
      href: '/profile',
      order: 3,
      label: profileTabLabel,
      destination: 'profile',
      testID: Handles.tabProfile,
      alsoActiveUnder: ['/more'],
    },
  ],
  session: SessionProvider,
  ownName: useOwnName,
  prefetch: () =>
    Promise.all([
      ProfileScreen.preload().then(() => ProfileEditScreen.preload()),
    ]),
});

/** Offer the history link only where the host supplies the games catalogue. */
export function profileWithGames(component: SubRoute['component']) {
  const path = '/profile/games';
  return defineSubClient({
    ...PROFILE_CLIENT,
    routes: [...PROFILE_CLIENT.routes, { path, component }],
    chrome: (props) => (
      <ProfileScreenSlotsProvider value={{ personalGamesHref: path }}>
        {props.children}
      </ProfileScreenSlotsProvider>
    ),
  });
}
