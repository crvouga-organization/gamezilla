import { expect, test } from 'bun:test';
import { assertProperty } from '@platform/property-shared/assert-property';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import sql from '@platform/sql-shared/sql';
import { openConformanceDb } from '@product/permissions-shared/world';
import { SPACE_TABLES } from '@product/spaces-harness/space-decision-world';
import { MySpaceIdsLoader } from '@product/spaces-server/load-my-space-ids-sql';
import { spaceFollowers } from '@product/spaces-server/space-followers';
import { roomTopic } from '@product/spaces-shared/space-room-topic';
import fc from 'fast-check';

const PEOPLE = ['ada', 'bob', 'cid', 'dee'] as const;
const person = fc.constantFrom(...PEOPLE);

const space = fc.record({
  host: person,
  account: fc.option(person, { nil: '' }),
  state: fc.constantFrom('live', 'stopped', 'ended', 'deleted'),
  members: fc.uniqueArray(fc.record({ who: person, isGone: fc.boolean() }), {
    selector: ({ who }) => who,
    maxLength: PEOPLE.length,
  }),
});
type Space = typeof space extends fc.Arbitrary<infer T> ? T : never;

const stampOf = (at: number) => new Date(at * 60_000).toISOString();

async function store(db: SqlClient, id: string, one: Space): Promise<void> {
  const at = stampOf(Number(id));
  const when = (state: Space['state']) => (one.state === state ? at : null);
  await db.run(sql`INSERT INTO spaces (
    id, host_id, host_member_id, host_account_id, visibility, created_at, updated_at, stopped_at, ended_at, deleted_at
  ) VALUES (${id}, ${'phone'}, ${one.host}, ${one.account}, ${'private'}, ${at}, ${at},
    ${when('stopped')}, ${when('ended')}, ${when('deleted')})`);
  for (const { who, isGone } of one.members)
    await db.run(sql`INSERT INTO spaces_users (
      id, space_id, user_id, joined, participation_revision, created_at, updated_at, deleted_at
    ) VALUES (${`${id}-${who}`}, ${id}, ${who}, ${true}, ${1}, ${at}, ${at}, ${isGone ? at : null})`);
}

test('whoever may follow a space is found as its follower', async () => {
  await assertProperty(
    'space-followers',
    fc.asyncProperty(
      fc.array(space, { minLength: 1, maxLength: 6 }),
      async (spaces) => {
        const db = await openConformanceDb(SPACE_TABLES);
        try {
          for (const [at, one] of spaces.entries())
            await store(db, String(at), one);
          const topics = spaces.map((_, at) => roomTopic(String(at)));
          const followers = await spaceFollowers({ db, topics });
          for (const who of PEOPLE)
            for (const id of await new MySpaceIdsLoader(db).load(who))
              expect(followers.get(roomTopic(id))).toContain(who);
        } finally {
          await db.disconnect();
        }
      }
    ),
    { numRuns: 40 }
  );
}, 60_000);

test('the space that changed last is followed first', async () => {
  const db = await openConformanceDb(SPACE_TABLES);
  try {
    for (const id of ['2', '9', '4'])
      await store(db, id, {
        host: 'ada',
        account: '',
        state: 'live',
        members: [{ who: 'bob', isGone: false }],
      });
    expect(await new MySpaceIdsLoader(db).load('ada')).toEqual(['9', '4', '2']);
    expect(await new MySpaceIdsLoader(db).load('bob')).toEqual(['9', '4', '2']);
    expect(await new MySpaceIdsLoader(db).load('cid')).toEqual([]);
  } finally {
    await db.disconnect();
  }
});

test('nobody is looked up for a topic that is not a space', async () => {
  const db = await openConformanceDb(SPACE_TABLES);
  try {
    expect([
      ...(await spaceFollowers({ db, topics: ['system:client_config'] })),
    ]).toEqual([]);
  } finally {
    await db.disconnect();
  }
});
