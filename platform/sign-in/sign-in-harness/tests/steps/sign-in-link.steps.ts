import { expect } from 'bun:test';
import { requestEmailLink } from '@platform/sign-in-harness/authentication-attempts';
import { openEmailLinkNumber } from '@platform/sign-in-harness/sign-in-actions';
import {
  mailWorks,
  startSigningIn,
} from '@platform/sign-in-harness/sign-in-events';
import {
  emailLinksMailed,
  latestEmailLink,
  signInMethodsOffered,
  signInMethodsOfferedTo,
} from '@platform/sign-in-inhouse-harness/email-link-reads';
import {
  lastOutcome,
  signedInUser,
} from '@platform/sign-in-inhouse-harness/reads';
import { AUTH_ERROR } from '@platform/sign-in-shared/auth-error-code';
import type { SignInSteps } from './world';
import { device, Given, linkOf, ownEmailAddress, Then, When } from './world';

const MINUTE_MS = 60_000;

async function askAt(
  w: SignInSteps,
  actor: string,
  email: string
): Promise<void> {
  await w.s.apply(requestEmailLink, { clientId: device(w, actor), email });
  w.asked.push(email);
  w.links.set(actor, w.asked.length);
}

async function openAsked(w: SignInSteps, actor: string): Promise<void> {
  const number = linkOf(w, actor);
  if ((await w.s.read(emailLinksMailed))[number - 1] === undefined)
    throw new Error(`no sign-in link number ${String(number)}`);
  await w.s.apply(openEmailLinkNumber, { clientId: device(w, actor), number });
}

Given('{actor} has asked for a sign-in link at {string}', askAt);

Given(
  '{actor} asked for a sign-in link at {string} {int} minutes ago',
  async (w, actor: string, email: string, minutes: number) => {
    await askAt(w, actor, email);
    await w.s.advanceTime(minutes * MINUTE_MS);
  }
);

Given(
  '{actor} has signed in with a sign-in link sent to {string}',
  async (w, actor: string, email: string) => {
    await askAt(w, actor, email);
    await openAsked(w, actor);
    const account = await w.s.read(signedInUser, device(w, actor));
    if (account === null) {
      throw new Error(`${actor} could not sign in with a sign-in link`);
    }
    w.accounts.set(actor, account);
  }
);

When('{actor} asks for a sign-in link at {string}', askAt);

Then(
  '{actor} is told a sign-in link is on its way to {string}',
  async (w, actor: string, email: string) => {
    expect(w.asked[linkOf(w, actor) - 1]).toBe(email);
    expect(await w.s.read(lastOutcome, device(w, actor))).toEqual({
      kind: 'ok',
    });
  }
);

Then(
  'the sign-in link arrives in the mailbox of {string}',
  async (w, email: string) => {
    const mailed = await w.s.read(emailLinksMailed);
    expect(mailed).toHaveLength(w.asked.length);
    expect(mailed.at(-1)?.email).toBe(email);
  }
);

When('{actor} opens the( same) sign-in link( again)', openAsked);

Then('{actor} cannot open the sign-in link', async (w, actor: string) => {
  expect(await w.s.read(latestEmailLink, ownEmailAddress(actor))).toBeNull();
});

Then(
  '{actor} is told the sign-in link no longer works',
  async (w, actor: string) => {
    expect(await w.s.read(lastOutcome, device(w, actor))).toEqual({
      kind: 'error',
      code: AUTH_ERROR.expired,
    });
  }
);

Given('this environment has a way to send mail', async (w) => {
  await w.s.apply(mailWorks, true);
  expect(await w.s.read(signInMethodsOffered)).toContain('email');
});

Given('this environment has no way to send mail', async (w) => {
  await w.s.apply(mailWorks, false);
});

When('{actor} starts signing in', async (w, actor: string) => {
  await w.s.apply(startSigningIn, device(w, actor));
});

Then('{actor} is not offered a sign-in link', async (w, actor: string) => {
  const offered = await w.s.read(signInMethodsOfferedTo, device(w, actor));
  expect(offered).not.toBeNull();
  expect(offered).not.toContain('email');
});
