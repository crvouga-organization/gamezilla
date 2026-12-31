import { expect, test } from 'bun:test';
import {
  judge,
  reportPrediction,
} from '@platform/sign-in-harness/sign-in-judge';
import type {
  Act,
  Method,
  Snapshot,
} from '@platform/sign-in-harness/sign-in-record';
import { NO_ACT } from '@platform/sign-in-harness/sign-in-record';
import type { Facts, SignInRule } from '@platform/sign-in-harness/sign-in-turn';

const NOTHING: Snapshot = {
  atMs: 1_700_000_000_000,
  methods: new Map(),
  accounts: new Set(),
  open: new Map(),
  held: new Map(),
  retiring: new Set(),
  stored: new Map(),
};

const MAILBOX = 'email|uma@mail.test';
const GOOGLE = 'google|uma';

function kept(key: string, account: string, verified = true): Method {
  return {
    key,
    row: key,
    provider: key.slice(0, key.indexOf('|')),
    account,
    email: 'uma@mail.test',
    verified,
    hidden: false,
    forwarded: false,
  };
}

function withMethods(...methods: readonly Method[]): Snapshot {
  return {
    ...NOTHING,
    methods: new Map(methods.map((method) => [method.key, method])),
    accounts: new Set(methods.map(({ account }) => account)),
  };
}

function proves(device: string, key: string): Act {
  return { ...NO_ACT, kind: 'prove', device, proves: key };
}

function steals(device: string, from: string): Act {
  return { ...NO_ACT, kind: 'steal', device, from };
}

function noFacts(): Facts {
  return {
    tokens: new Set(),
    startedAt: new Map(),
    signedOut: new Set(),
    mailedAt: new Map(),
    mailsUsed: new Set(),
    askedAt: new Map(),
    forwarding: new Map(),
    codes: new Map(),
    deadCodes: new Set(),
    broken: new Map(),
  };
}

function rulesBroken(
  after: Snapshot,
  acts: readonly Act[]
): readonly SignInRule[] {
  const facts = noFacts();
  judge({
    before: NOTHING,
    after,
    acts: acts.map((act) => ({ act, worked: true })),
    facts,
  });
  return [...facts.broken.keys()];
}

function signedIn(held: Readonly<Record<string, string>>): Snapshot {
  return {
    ...withMethods(kept(MAILBOX, 'uma')),
    held: new Map(Object.entries(held)),
    open: new Map(Object.values(held).map((token) => [token, 'uma'])),
  };
}

test('a copied sign-in opens the account that the device it came from proved', () => {
  const signIn = proves('c0', MAILBOX);
  expect(
    rulesBroken(signedIn({ c0: 'one', c2: 'one' }), [
      signIn,
      steals('c2', 'c0'),
    ])
  ).toEqual([]);
  expect(
    rulesBroken(signedIn({ c0: 'one', c1: 'one', c2: 'one' }), [
      steals('c2', 'c1'),
      steals('c1', 'c0'),
      signIn,
    ])
  ).toEqual([]);
});

test('a copied sign-in opens nothing that nobody proved', () => {
  expect(
    rulesBroken(signedIn({ c0: 'one', c2: 'one' }), [
      proves('c1', MAILBOX),
      steals('c2', 'c0'),
    ])
  ).toEqual(['only-proven-accounts-open']);
});

test('a device that copied one sign-in may not hold another', () => {
  expect(
    rulesBroken(signedIn({ c0: 'one', c2: 'two' }), [
      proves('c0', MAILBOX),
      steals('c2', 'c0'),
    ])
  ).toEqual(['only-proven-accounts-open']);
});

const BOTH = [proves('c0', GOOGLE), proves('c1', MAILBOX)];

test('a verified matching address joins the account that was founded at the same moment', () => {
  expect(
    rulesBroken(withMethods(kept(GOOGLE, 'uma'), kept(MAILBOX, 'uma')), BOTH)
  ).toEqual([]);
});

test('an address that is not verified founds an account of its own', () => {
  expect(
    rulesBroken(
      withMethods(kept(GOOGLE, 'uma', false), kept(MAILBOX, 'ulf')),
      BOTH
    )
  ).toEqual([]);
  expect(
    rulesBroken(
      withMethods(kept(GOOGLE, 'uma', false), kept(MAILBOX, 'uma')),
      BOTH
    )
  ).toEqual(['methods-join-with-proof']);
});

test('every way to differ from the reference model has a claim of its own', () => {
  const claims = [
    'c0 open the email link mailed to uma@mail.test: expected error:expired, got error:link_mismatch',
    'apple|uma address uma@mail.test, model says uma@unverified.test',
    'google|uma owned by uma, model says ulf',
    'missing identity google|uma',
  ].map((difference) => {
    const facts = noFacts();
    reportPrediction(facts, difference);
    return facts.broken.get('answers-follow-the-rules')?.claim;
  });
  expect(new Set(claims).size).toBe(claims.length);
});
