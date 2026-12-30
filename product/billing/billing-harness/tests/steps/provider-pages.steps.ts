import {
  leaveCheckout,
  manageSubscription,
  openBilling,
} from '@product/billing-harness/billing-actions';
import { STRIPE_PAGE } from '@product/billing-harness/billing-gestures';
import {
  fillTestCheckout,
  onCheckout,
  openCheckout,
  returnFromPortal,
} from '@product/billing-harness/checkout-actions';
import { registerBillingPages } from '@product/billing-harness/provider-pages.steps';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { visible } from '@product/test-world-harness/observations';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

registerBillingPages<HarnessWorld>({
  showOffer: async (w) => {
    await w.s.apply(signInWithGoogle, 'alice');
    await w.s.apply(openBilling, 'alice');
  },
  leaveCheckout: async (w) => {
    await w.s.apply(leaveCheckout, 'alice');
  },
  openCheckout: async (w) => {
    await w.s.apply(openCheckout, 'alice');
  },
  seeCheckout: async (w) => {
    await w.s.until((s) => onCheckout(s, 'alice'), { pred: Boolean });
    await w.s.apply(fillTestCheckout, 'alice');
  },
  openPortal: async (w) => {
    await w.s.apply(manageSubscription, 'alice');
  },
  seePortal: async (w) => {
    await w.s.until((s) => visible(s, 'alice', [STRIPE_PAGE.portalReturn]), {
      pred: Boolean,
    });
    await w.s.apply(returnFromPortal, 'alice');
  },
});
