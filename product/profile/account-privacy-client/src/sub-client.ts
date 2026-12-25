import { deferredComponent } from '@platform/async-client/deferred-component';
import { defineSubClient } from '@product/app-module-client/client';

const PrivacyScreen = deferredComponent(
  () => import('./privacy-screen'),
  'PrivacyScreen'
);

export const ACCOUNT_PRIVACY_CLIENT = defineSubClient({
  name: 'account-privacy',
  routes: [
    {
      path: '/profile/privacy',
      component: PrivacyScreen,
    },
    {
      path: '/profile/privacy/export/:accountId',
      component: PrivacyScreen,
    },
  ],
});
