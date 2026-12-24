import { defineSubClient } from '@product/app-module-client/client';
import { deferredComponent } from '@platform/async-client/deferred-component';
import { CheckoutReturnProvider } from './checkout-return';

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
  session: CheckoutReturnProvider,
});
