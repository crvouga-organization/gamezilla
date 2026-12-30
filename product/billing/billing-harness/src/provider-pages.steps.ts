import { stepsFor } from '@platform/gherkin-shared/registry';

type BillingPages<W> = {
  showOffer: (w: W) => Promise<void>;
  leaveCheckout: (w: W) => Promise<void>;
  openCheckout: (w: W) => Promise<void>;
  seeCheckout: (w: W) => Promise<void>;
  openPortal: (w: W) => Promise<void>;
  seePortal: (w: W) => Promise<void>;
};

export function registerBillingPages<W>(pages: BillingPages<W>): void {
  const { Given, When, Then } = stepsFor<W>();
  Given(
    'Alice is signed in and looking at the subscription offer',
    pages.showOffer
  );
  Given(
    'Alice is back at the subscription offer after leaving checkout without paying',
    async (w) => {
      await pages.showOffer(w);
      await pages.leaveCheckout(w);
    }
  );
  When('Alice chooses to start the free trial', pages.openCheckout);
  Then('Alice can enter a payment method at checkout', pages.seeCheckout);
  When('Alice chooses to manage her subscription', pages.openPortal);
  Then('Alice can return to the app from the billing portal', pages.seePortal);
}
