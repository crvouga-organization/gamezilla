import { BrokenContract } from '@platform/deterministic-scenario-shared/broken-contract';
import type { SystemInvariant } from '@platform/deterministic-scenario-shared/system-definition';
import {
  forwardingShownWrongly,
  lockedOut,
  shownWrongly,
  unfinishedSignOut,
} from './sign-in-recovery';
import type { SignInRule } from './sign-in-turn';
import type { SignInWorld } from './sign-in-world';
import { lookAround } from './sign-in-world';

type Declared = Pick<
  SystemInvariant<SignInWorld>,
  'id' | 'contract' | 'severity' | 'basis' | 'scope' | 'evidence'
>;

const SPECS = 'product/auth/specs';

const COMMON = {
  domain: 'auth',
  guarantee: 'safety',
  needs: ['virtualTime'],
  trust: 'proven',
} as const;

function judged(
  rule: SignInRule,
  declared: Declared
): SystemInvariant<SignInWorld> {
  return {
    ...COMMON,
    ...declared,
    timing: 'step',
    check: ({ surface }) => {
      const breach = surface.facts.broken.get(rule);
      if (breach !== undefined)
        throw new BrokenContract(
          breach.claim ?? declared.contract,
          breach.evidence
        );
    },
  };
}

function recovered(
  broken: (world: SignInWorld) => Promise<string | null>,
  declared: Declared
): SystemInvariant<SignInWorld> {
  return {
    ...COMMON,
    ...declared,
    domain: 'recovery',
    guarantee: 'recovery',
    timing: 'settled',
    check: async ({ surface }) => {
      const evidence = await broken(surface);
      if (evidence !== null)
        throw new BrokenContract(declared.contract, evidence);
    },
  };
}

const ACCESS: readonly SystemInvariant<SignInWorld>[] = [
  judged('only-proven-accounts-open', {
    id: 'sign-in.only-proven-accounts-open',
    contract:
      'A device gets into an account only by proving one of its sign-in methods there and then.',
    scope: 'every new sign-in on every device',
    severity: 'critical',
    evidence: 'the device and the account it got into',
    basis: `${SPECS}/sign-in-link.feature`,
  }),
  judged('methods-join-with-proof', {
    id: 'sign-in.methods-join-with-proof',
    contract:
      'A sign-in method joins an account only with proof of both: from a device that is signed in, by confirming, or when both email addresses are verified.',
    scope: 'every sign-in method that starts to belong to an account',
    severity: 'critical',
    evidence: 'the method and the account it joined',
    basis: `${SPECS}/matching-accounts.feature`,
  }),
  judged('method-keeps-its-account', {
    id: 'sign-in.method-keeps-its-account',
    contract:
      'An outside account gets into one account and never moves to another.',
    scope: 'every sign-in method, before and after each request',
    severity: 'critical',
    evidence: 'the method and both accounts',
    basis: `${SPECS}/sign-in-methods.feature`,
  }),
  judged('methods-are-kept', {
    id: 'sign-in.methods-are-kept',
    contract:
      'A sign-in method leaves an account only when its owner removes it, deletes it at Apple or deletes the account.',
    scope: 'every sign-in method, before and after each request',
    severity: 'critical',
    evidence: 'the method that disappeared and its account',
    basis: `${SPECS}/sign-in-methods.feature`,
  }),
  judged('one-method-per-provider', {
    id: 'sign-in.one-method-per-provider',
    contract: 'An account has at most one sign-in method from each provider.',
    scope: 'every account',
    severity: 'high',
    evidence: 'the account and the provider',
    basis: `${SPECS}/sign-in-methods.feature`,
  }),
  judged('last-method-stays', {
    id: 'sign-in.last-method-stays',
    contract: 'The last sign-in method of an account cannot be removed.',
    scope: 'every account that had a sign-in method',
    severity: 'critical',
    evidence: 'the account without a sign-in method',
    basis: `${SPECS}/sign-in-methods.feature`,
  }),
  {
    ...judged('accounts-are-whole', {
      id: 'sign-in.accounts-are-whole',
      contract:
        'Every sign-in and every method belongs to an account that exists, also after a request was cut short or an account was deleted while somebody signed in or connected a method.',
      scope: 'all stored accounts, sign-in methods and sign-ins',
      severity: 'critical',
      evidence: 'the part that has no account, or the account without a method',
      basis: `${SPECS}/provider-trouble.feature; product/profile/specs/account-deletion.feature`,
    }),
    domain: 'persistence',
    guarantee: 'transaction',
  },
];

const ENDS: readonly SystemInvariant<SignInWorld>[] = [
  judged('ended-stays-ended', {
    id: 'sign-in.ended-stays-ended',
    contract:
      'A sign-in that ended, on its own or on a device that stole it, never works again.',
    scope: 'every sign-in that was ever used',
    severity: 'critical',
    evidence: 'the account it opened again',
    basis: `${SPECS}/stolen-sign-ins.feature`,
  }),
  judged('sign-in-lapses', {
    id: 'sign-in.lapses-after-thirty-days',
    contract: 'A sign-in lapses 30 days after it starts.',
    scope: 'every sign-in that still works',
    severity: 'high',
    evidence: 'how long ago it started',
    basis: `${SPECS}/sign-in-ends.feature`,
  }),
  judged('sign-in-lasts', {
    id: 'sign-in.lasts-until-it-is-ended',
    contract:
      'A sign-in works until it lapses or somebody of the same account ends it.',
    scope:
      'every sign-in that worked before a request, server stops and lost answers included',
    severity: 'critical',
    evidence: 'the account whose sign-in ended',
    basis: `${SPECS}/sign-in-ends.feature`,
  }),
  judged('sign-out-is-kept', {
    id: 'sign-in.sign-out-is-never-forgotten',
    contract:
      'Signing out ends the sign-in at the server, or the device keeps the sign-out until it arrives.',
    scope: 'every sign-out, on or off line',
    severity: 'high',
    evidence: 'the device that signed out',
    basis: `${SPECS}/stolen-sign-ins.feature`,
  }),
  judged('signed-out-everywhere', {
    id: 'sign-in.everywhere-reaches-every-device',
    contract:
      'Once a person is told they signed out everywhere, no earlier sign-in to that account works.',
    scope: 'every stored sign-in of the account',
    severity: 'critical',
    evidence: 'the account with a sign-in left',
    basis: `${SPECS}/sign-in-ends.feature`,
  }),
  judged('connecting-replaces', {
    id: 'sign-in.connecting-shuts-out-a-stolen-sign-in',
    contract:
      'Connecting a sign-in method replaces the sign-in of that device, and the old one stops working.',
    scope: 'every device that connected a method',
    severity: 'critical',
    evidence: 'the device whose old sign-in works',
    basis: `${SPECS}/stolen-sign-ins.feature`,
  }),
  judged('ending-at-apple', {
    id: 'sign-in.ending-at-apple-signs-out',
    contract:
      'Stopping Sign in with Apple, or deleting the only sign-in method at Apple, signs the account out everywhere.',
    scope: 'every notice from Apple that the server accepted',
    severity: 'high',
    evidence: 'the account that is still signed in',
    basis: `${SPECS}/at-google-and-apple.feature`,
  }),
  judged('repeated-notice', {
    id: 'sign-in.repeated-notice-changes-nothing',
    contract:
      'A notice from Apple that was already handled changes nothing when it comes again.',
    scope: 'every notice from Apple that comes again',
    severity: 'high',
    evidence: 'what the repeat ended or removed',
    basis: `${SPECS}/at-google-and-apple.feature`,
  }),
];

const PROOFS: readonly SystemInvariant<SignInWorld>[] = [
  judged('link-works-once', {
    id: 'sign-in.link-works-once',
    contract: 'A sign-in link signs somebody in once.',
    scope: 'every link, also opened on two devices at once',
    severity: 'critical',
    evidence: 'the device that used it again',
    basis: `${SPECS}/sign-in-link.feature`,
  }),
  judged('link-in-time', {
    id: 'sign-in.link-lapses-after-ten-minutes',
    contract: 'A sign-in link lapses 10 minutes after it was asked for.',
    scope: 'every link that signed somebody in',
    severity: 'high',
    evidence: 'the device and how late it was',
    basis: `${SPECS}/sign-in-link.feature`,
  }),
  judged('question-in-time', {
    id: 'sign-in.confirming-lapses-after-ten-minutes',
    contract:
      'The chance to confirm a matching account, or to keep it separate, lapses after 10 minutes.',
    scope: 'every matching account that was confirmed or kept separate',
    severity: 'high',
    evidence: 'the device and how late it was',
    basis: `${SPECS}/matching-accounts.feature`,
  }),
  judged('recovery-code-works-once', {
    id: 'sign-in.recovery-code-works-once',
    contract:
      'A recovery code gets somebody in once, and not at all after it was replaced or its passkey was removed.',
    scope: 'every recovery code, also used on two devices at once',
    severity: 'critical',
    evidence: 'the device that used it',
    basis: `${SPECS}/passkey.feature`,
  }),
  judged('recovering-shuts-out', {
    id: 'sign-in.recovering-shuts-out-every-device',
    contract:
      'Once a recovery code got somebody back in, no earlier sign-in to that account works.',
    scope: 'every stored sign-in of the account',
    severity: 'critical',
    evidence: 'the account with a sign-in left',
    basis: `${SPECS}/passkey.feature`,
  }),
  judged('link-reaches-its-mailbox', {
    id: 'sign-in.link-reaches-only-its-mailbox',
    contract:
      'A sign-in link that is asked for arrives once, in the mailbox of that email address and nowhere else.',
    scope: 'every request for a link while mail works',
    severity: 'critical',
    evidence: 'the request and the mail that left',
    basis: `${SPECS}/sign-in-link.feature`,
  }),
  judged('trouble-fails-plainly', {
    id: 'sign-in.provider-trouble-fails-plainly',
    contract:
      'While a provider is having trouble, signing in with it fails plainly.',
    scope: 'every sign-in at a provider that has trouble',
    severity: 'medium',
    evidence: 'the answer that was expected and the one that came',
    basis: `${SPECS}/provider-trouble.feature`,
  }),
  {
    ...judged('answers-follow-the-rules', {
      id: 'sign-in.answers-follow-the-rules',
      contract:
        'An undisturbed request has exactly the answer and the effect that the rules of accounts and sign-in methods give.',
      scope:
        'every request that nothing interrupted, against the reference model',
      severity: 'high',
      evidence: 'what the rules say and what happened',
      basis: `${SPECS}/sign-in-methods.feature`,
    }),
    guarantee: 'transaction',
  },
];

const RECOVERY: readonly SystemInvariant<SignInWorld>[] = [
  recovered(shownWrongly, {
    id: 'sign-in.device-shows-what-the-server-grants',
    contract:
      'Once everything works again, a device shows the account the server lets it into, or none.',
    scope: 'every device after recovery',
    severity: 'high',
    evidence: 'the device, what it shows and what the server grants',
    basis: `${SPECS}/sign-in-ends.feature`,
  }),
  recovered(
    async (world) => unfinishedSignOut(world, await lookAround(world)),
    {
      id: 'sign-in.sign-outs-arrive',
      contract:
        'Once a device is back online, every sign-out it was asked for has ended that sign-in.',
      scope: 'every sign-out, also one asked for offline',
      severity: 'high',
      evidence: 'the account that is still open',
      basis: `${SPECS}/stolen-sign-ins.feature`,
    }
  ),
  recovered(
    async (world) => forwardingShownWrongly(world, await lookAround(world)),
    {
      id: 'sign-in.forwarding-is-shown-as-set-at-apple',
      contract:
        'Once every notice arrived, an Apple sign-in method with a hidden email address shows whether mail is forwarded as its owner last set it at Apple.',
      scope: 'every hidden email address whose forwarding was changed at Apple',
      severity: 'medium',
      evidence: 'the method, what was set at Apple and what is shown',
      basis: `${SPECS}/at-google-and-apple.feature`,
    }
  ),
  recovered(lockedOut, {
    id: 'sign-in.everyone-gets-back-in',
    contract:
      'Once everything works again, every sign-in method gets a new device into its own account.',
    scope: 'every sign-in method that still exists at its provider',
    severity: 'critical',
    evidence: 'the method, its account and where it led',
    basis: `${SPECS}/provider-trouble.feature`,
  }),
];

export const SIGN_IN_INVARIANTS: readonly SystemInvariant<SignInWorld>[] = [
  ...ACCESS,
  ...ENDS,
  ...PROOFS,
  ...RECOVERY,
];
