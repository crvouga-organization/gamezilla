import { deferredComponent } from '@platform/async-client/deferred-component';
import { defineSubClient } from '@product/app-module-client/client';

const BillingScreen = deferredComponent(
  () => import('./billing-screen'),
  'BillingScreen'
);

export const BILLING_CLIENT = defineSubClient({
  name: 'billing',
  routes: [
    {
      path: '/more/billing',
      component: BillingScreen,
    },
  ],
});
