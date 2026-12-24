import { defineSubClient } from '@product/app-module-client/client';
import { deferredComponent } from '@platform/async-client/deferred-component';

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
