import { expect } from 'bun:test';
import { spawnActor } from '@product/test-world-harness/actions';
import {
  signInWithGoogle,
  signInWithGoogleAsAccount,
} from '@product/test-world-harness/auth-actions';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { focusActor } from '@product/test-world-harness/shell-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import {
  leaveCheckout,
  openBilling,
  subscribeToOffer,
} from './billing-actions';
import {
  billingButtonVisible,
  billingNotice,
  subscriptionEntitlement,
} from './billing-reads';

const SETTLE_MS = 6_000;
const ENTITLEMENT_WAIT = { maxMs: 20_000, stepMs: 500 } as const;

async function subscribe(w: HarnessWorld, actor: Actor): Promise<void> {
  await w.s.apply(openBilling, actor);
  await w.s.apply(subscribeToOffer, actor);
}

async function expectEntitlement(
  w: HarnessWorld,
  device: Actor,
  entitlement: 'none' | 'active'
): Promise<void> {
  await w.s.apply(focusActor, device);
  await w.s.until((harness) => subscriptionEntitlement(harness, device), {
    ...ENTITLEMENT_WAIT,
    pred: (shown) => shown === entitlement,
  });
}

Given('{actor} has subscribed to the offer', async (w, actor: Actor) => {
  await w.s.apply(signInWithGoogle, actor);
  await subscribe(w, actor);
});

When('{actor} subscribes to the offer', async (w, actor: Actor) => {
  await subscribe(w, actor);
});

When('{actor} views the subscription offer', async (w, actor: Actor) => {
  await w.s.apply(openBilling, actor);
});

When(
  "{actor} signs in with Google on {actor}'s device",
  async (w, person: Actor, device: Actor) => {
    await w.s.apply(spawnActor, person);
    await w.s.apply(signInWithGoogleAsAccount, device, person);
  }
);

Then('{actor} has no subscription entitlement', async (w, actor: Actor) => {
  await w.s.apply(openBilling, actor);
  await expectEntitlement(w, actor, 'none');
});

Then(
  "Bob has no subscription entitlement on {actor}'s device",
  async (w, device: Actor) => {
    await w.s.apply(openBilling, device);
    await expectEntitlement(w, device, 'none');
  }
);

Then('{actor} has a subscription entitlement', async (w, actor: Actor) => {
  await w.s.advanceTime(SETTLE_MS);
  await expectEntitlement(w, actor, 'active');
});

When('{actor} leaves checkout without paying', async (w, actor: Actor) => {
  await w.s.apply(openBilling, actor);
  await w.s.apply(leaveCheckout, actor);
});

Then(
  '{actor} is offered to manage their subscription',
  async (w, actor: Actor) => {
    await w.s.until(
      (harness) => billingButtonVisible(harness, actor, 'manage'),
      {
        ...ENTITLEMENT_WAIT,
        pred: (offered) => offered,
      }
    );
  }
);

Then('{actor} is offered to subscribe', async (w, actor: Actor) => {
  await w.s.until(
    (harness) => billingButtonVisible(harness, actor, 'subscribe'),
    {
      ...ENTITLEMENT_WAIT,
      pred: (offered) => offered,
    }
  );
});

Then('{actor} is not offered to subscribe', async (w, actor: Actor) => {
  expect(await w.s.read(billingButtonVisible, actor, 'subscribe')).toBe(false);
});

Then(
  '{actor} is told subscribing needs a connection',
  async (w, actor: Actor) => {
    await w.s.until((harness) => billingNotice(harness, actor), {
      ...ENTITLEMENT_WAIT,
      pred: (notice) => notice === 'offline',
    });
  }
);

Then(
  '{actor} is asked to sign in before subscribing',
  async (w, actor: Actor) => {
    expect(await w.s.read(billingButtonVisible, actor, 'unlock')).toBe(true);
  }
);
