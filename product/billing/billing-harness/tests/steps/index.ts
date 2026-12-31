import '@product/account-privacy-harness/privacy.steps';

import '@product/test-world-harness/platform';

import { privacyTimePasses } from '@product/account-privacy-harness/privacy-actions';
import {
  makeSubscriptionPayment,
  pauseCancellation,
} from '@product/billing-harness/account-privacy';
import {
  openBilling,
  subscribeToOffer,
} from '@product/billing-harness/billing-actions';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { useHarnessWorld } from '@product/test-world-harness/spec-world';
import { BILLING_SYSTEM } from '../open-billing-harness';

const modules = new Bun.Glob('**/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...modules].sort()) await import(`./${file}`);

const exported = new Bun.Glob('../../src/*.steps.ts').scanSync(import.meta.dir);
for (const file of [...exported].sort()) await import(`./${file}`);

useHarnessWorld({
  system: BILLING_SYSTEM,
  extend: (w) => ({
    beforeAccountDeletion: async (
      actor: Actor,
      completion: 'confirmed' | 'completed'
    ) => {
      await w.s.apply(signInWithGoogle, actor);
      await w.s.apply(openBilling, actor);
      await w.s.apply(subscribeToOffer, actor);
      await w.s.apply(privacyTimePasses, 7 * 86_400_000 + 1_000);
      await w.s.apply(
        makeSubscriptionPayment,
        String(await w.s.read(signedInAccountOf, actor))
      );
      if (completion === 'confirmed') await w.s.apply(pauseCancellation);
    },
  }),
});

import { signedInAccountOf } from '@product/test-world-harness/identity';
