import { defineSubClient } from '@libs/sub-client-ts/client';
import { deferredComponent } from '@pkgs/async-root-client-ts/deferred-component';

const UsageScreen = deferredComponent(
  () => import('./usage-screen'),
  'UsageScreen'
);

export const PERMISSIONS_CLIENT = defineSubClient({
  name: 'permissions',
  routes: [
    {
      path: '/more/usage',
      component: UsageScreen,
    },
  ],
});
