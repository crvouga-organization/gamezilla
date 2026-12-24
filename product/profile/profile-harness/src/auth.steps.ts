import { expect } from 'bun:test';
import {
  signInWithApple,
  signOut,
} from '@product/test-world-harness/auth-actions';
import { Then, When } from '@product/test-world-harness/define';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import type { Actor } from '@product/test-world-harness/parameter-types';
import { otherDevice } from '@product/test-world-harness/platform';
import {
  focusActor,
  openAccount,
} from '@product/test-world-harness/shell-actions';
import {
  signedOutShown,
  signInMethodsShown,
} from '@product/test-world-harness/sign-in-method-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import {
  recall,
  signedInAccountKey,
} from '@product/test-world-harness/spec-world';

const SECOND_MS = 1_000;
const METHODS_WAIT_MS = 20_000;

async function signedOutWithin(
  w: HarnessWorld,
  device: string,
  seconds: number
): Promise<void> {
  await w.s.apply(focusActor, device);
  await w.s.until((harness) => signedOutShown(harness, device), {
    pred: (signedOut) => signedOut,
    maxMs: seconds * SECOND_MS,
  });
}

When('{actor} signs in with Apple', async (w, actor: Actor) => {
  await w.s.apply(signInWithApple, actor, { account: 'icloud' });
});

When(
  '{actor} signs in with Apple using the same address',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithApple, actor, { account: 'gmail' });
  }
);

When(
  '{actor} signs in with Apple and hides their address',
  async (w, actor: Actor) => {
    await w.s.apply(signInWithApple, actor, {
      account: 'gmail',
      hideEmail: true,
    });
  }
);

When('{actor} signs out', async (w, actor: Actor) => {
  await w.s.apply(openAccount, actor);
  await w.s.apply(signOut, actor);
});

Then('{actor} is signed out', async (w, actor: Actor) => {
  expect(await w.s.read(signedOutShown, actor)).toBe(true);
});

Then(
  '{actor} is signed out within {int} seconds',
  async (w, actor: Actor, seconds: number) => {
    await signedOutWithin(w, actor, seconds);
  }
);

Then(
  "{actor}'s other device is signed out within {int} seconds",
  async (w, actor: Actor, seconds: number) => {
    await signedOutWithin(w, otherDevice(actor), seconds);
  }
);

function rememberedSignedInAccount(w: HarnessWorld, actor: Actor): string {
  const key = signedInAccountKey(actor);
  const account = recall(w, key);
  if (typeof account !== 'string') {
    throw new Error(`"${key}" was remembered as a non-string account id`);
  }
  return account;
}

Then(
  '{actor} is (still )signed into the same account',
  async (w, actor: Actor) => {
    expect(await w.s.read(signedInAccountOf, actor)).toBe(
      rememberedSignedInAccount(w, actor)
    );
  }
);

Then('{actor} is signed into a different account', async (w, actor: Actor) => {
  const account = await w.s.read(signedInAccountOf, actor);
  expect(account).not.toBeNull();
  expect(account).not.toBe(rememberedSignedInAccount(w, actor));
});

async function signInMethodsWithin(
  w: HarnessWorld,
  actor: Actor,
  methods: readonly string[],
  maxMs: number
): Promise<void> {
  await w.s.until((harness) => signInMethodsShown(harness, actor), {
    pred: (shown) => shown?.join(',') === methods.join(','),
    maxMs,
  });
}

Then(
  "{actor}'s sign-in methods are (still ){methods}",
  async (w, actor: Actor, methods: readonly string[]) => {
    await signInMethodsWithin(w, actor, methods, METHODS_WAIT_MS);
  }
);

Then(
  "{actor}'s sign-in methods are {methods} within {int} seconds",
  async (w, actor: Actor, methods: readonly string[], seconds: number) => {
    await signInMethodsWithin(w, actor, methods, seconds * SECOND_MS);
  }
);
