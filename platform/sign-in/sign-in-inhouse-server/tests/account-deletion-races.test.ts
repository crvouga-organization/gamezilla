import { expect, test } from 'bun:test';
import { createAuthServerAdapter } from '@platform/sign-in-inhouse-server/create-auth-server-adapter';
import { IdentityLinker } from '@platform/sign-in-inhouse-server/identity-linker';
import type { Person, Statement } from './account-deletion-fixture';
import {
  deletionWorld,
  JOURNEYS,
  MONITORING,
  noting,
  SIGNING_IN_WITH_EMAIL,
} from './account-deletion-fixture';
import {
  emailLinkFixture,
  FABRICS,
  googleIdentity,
} from './email-link-fixture';

const ALICE = 'alice@example.com';

const EVERY_JOURNEY = FABRICS.flatMap((fabric) =>
  JOURNEYS.map((journey) => [journey.what, fabric, journey] as const)
);

test.each(EVERY_JOURNEY)(
  'an account deleted at any moment while %s leaves nothing behind and locks nobody out (%s)',
  async (_what, fabric, journey) => {
    await using world = await deletionWorld(fabric);
    const undisturbed = await world.travels(
      journey,
      await world.person(journey, 'undisturbed')
    );
    expect(undisturbed.token).not.toBeNull();
    for (const step of undisturbed.steps.keys()) {
      const person = await world.person(journey, `before-${String(step)}`);
      await world.travels(journey, person, step);
      const left = await world.tablesNaming(person.userId);
      const back = await world.getsBackIn(person);
      expect({ step, left, back }).toEqual({
        step,
        left: [],
        back: { google: true, email: true },
      });
    }
  }
);

test.each(FABRICS)(
  'a monitoring account deleted at any moment leaves nothing behind (%s)',
  async (fabric) => {
    await using world = await deletionWorld(fabric);
    const { token, steps } = await world.travels(
      MONITORING,
      await world.monitor()
    );
    expect(token).not.toBeNull();
    for (const step of steps.keys()) {
      const { userId, ...monitor } = await world.monitor();
      await world.travels(MONITORING, { userId, ...monitor }, step);
      const left = await world.tablesNaming(userId);
      expect({ step, left }).toEqual({ step, left: [] });
    }
  }
);

test.each(FABRICS)(
  'a sign-in is refused when its account is deleted just before it is stored (%s)',
  async (fabric) => {
    await using world = await deletionWorld(fabric);
    const open = (name: string) => world.person(SIGNING_IN_WITH_EMAIL, name);
    const undisturbed = await world.travels(
      SIGNING_IN_WITH_EMAIL,
      await open('undisturbed')
    );
    const person = await open('deleted');
    const refused = await world.travels(
      SIGNING_IN_WITH_EMAIL,
      person,
      undisturbed.steps.length - 1
    );
    expect(refused.said).toEqual({ error: 'user_missing' });
    expect(await world.tablesNaming(person.userId)).toEqual([]);
  }
);

test.each(FABRICS)(
  'connecting to a deleted account stores nothing, and the method opens a new account (%s)',
  async (fabric) => {
    const { db, deps, signIn } = await emailLinkFixture({ fabric });
    try {
      const { user } = await signIn(ALICE);
      const google = googleIdentity(ALICE, true);
      await db.transaction((tx) =>
        createAuthServerAdapter(deps).deleteUser(user.id, tx)
      );
      const connected = await db.transaction((tx) =>
        new IdentityLinker(tx, deps).link(user.id, google)
      );
      expect(connected).toEqual({ kind: 'error', error: 'expired' });
      const signedIn = await db.transaction((tx) =>
        new IdentityLinker(tx, deps).signIn(google, null)
      );
      expect(signedIn).toMatchObject({ kind: 'signed_in', created: true });
    } finally {
      await db.disconnect();
    }
  }
);

function storedFor(userId: string, { text, values }: Statement): boolean {
  return /^(INSERT INTO|UPDATE) (?!idp_users\b)/.test(text)
    ? values.includes(userId)
    : false;
}

function storedWithoutHolding(
  steps: readonly (readonly Statement[])[],
  { userId }: Person
): string[] {
  return steps.flatMap((statements) => {
    const held = statements.findIndex(
      ({ text, values }) =>
        text.startsWith('UPDATE idp_users SET updated_at = updated_at') &&
        values.includes(userId)
    );
    return statements
      .filter((_statement, at) => held === -1 || at < held)
      .filter((statement) => storedFor(userId, statement))
      .map(({ text }) => text);
  });
}

test.each(FABRICS)(
  'whatever is stored for an account is stored while its row is held (%s)',
  async (fabric) => {
    await using world = await deletionWorld(fabric);
    const stored = new Set<string | undefined>();
    for (const [index, journey] of JOURNEYS.entries()) {
      const person = await world.person(journey, `person-${String(index)}`);
      const { steps } = await world.travels(journey, person);
      expect(storedWithoutHolding(steps, person)).toEqual([]);
      for (const statement of steps.flat())
        if (storedFor(person.userId, statement))
          stored.add(/idp_\w+/.exec(statement.text)?.[0]);
    }
    expect([...stored].toSorted()).toEqual([
      'idp_accounts',
      'idp_link_tickets',
      'idp_oauth_states',
      'idp_pending_links',
      'idp_sessions',
    ]);
  }
);

test('the erasure takes the account row before anything that belongs to it', async () => {
  const { db, deps, signIn } = await emailLinkFixture();
  try {
    const { user } = await signIn(ALICE);
    const adapter = createAuthServerAdapter(deps);
    const statements: Statement[] = [];
    await db.transaction((tx) =>
      adapter.deleteUser(user.id, noting(tx, statements))
    );
    const erased = statements.map(
      ({ text }) => /^DELETE FROM (\w+)/.exec(text)?.[1]
    );
    expect(erased[0]).toBe('idp_users');
    expect(erased.toSorted()).toEqual(
      [...(adapter.erasableTables ?? [])].sort()
    );
  } finally {
    await db.disconnect();
  }
});
