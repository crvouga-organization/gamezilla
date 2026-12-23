import { expect, test } from 'bun:test';
import { reportQueueRunner } from '@libs/friends-server-ts/report-queue-runner';
import { blockUserMutation } from '@libs/friends-shared-ts/block-user-mutation';
import { reviewReport } from '@libs/friends-shared-ts/report-review';
import { permissionPolicyForAdmins } from '@libs/permissions-shared-ts/permission-policy';
import sql, { retypeSql } from '@pkgs/sql-root-shared-ts/sql';
import type { QueryCtx } from '@pkgs/sync-engine-shared-ts/queries-types';
import { applyMutation, openFriendsDb } from './friendship-harness';

async function seedReports(db: Awaited<ReturnType<typeof openFriendsDb>>) {
  await db.run(
    sql`INSERT INTO client_config (id,value) VALUES ('permission_policy',${JSON.stringify(permissionPolicyForAdmins(['admin']))})`
  );
  await db.run(
    sql`CREATE TABLE matchmaking_owners(id TEXT PRIMARY KEY,current_id TEXT,available BOOLEAN,created_at TEXT,updated_at TEXT,deleted_at TEXT)`
  );
  await db.run(
    sql`CREATE TABLE profile(id TEXT PRIMARY KEY,username TEXT,username_norm TEXT,username_changed_at TEXT,avatar_config TEXT,deleted_at TEXT,updated_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO profile(id,username) VALUES ('bob','bob'),('alice','alice')`
  );
  await db.run(
    sql`CREATE TABLE spaces(id TEXT PRIMARY KEY,host_account_id TEXT,title TEXT,deleted_at TEXT,updated_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO spaces(id,host_account_id,title) VALUES ('room','bob','Original')`
  );
  await db.run(
    sql`CREATE TABLE puzzle_content_revisions(id TEXT, document_id TEXT, owner_id TEXT,title TEXT,description TEXT,deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO puzzle_content_revisions VALUES ('rev','doc','bob','Test puzzle','Test description',NULL)`
  );

  await db.run(
    sql`CREATE TABLE puzzle_content_documents(id TEXT PRIMARY KEY,owner_id TEXT,published_revision_id TEXT,status TEXT,updated_at TEXT,deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO puzzle_content_documents VALUES ('doc','bob','rev','published',NULL,NULL)`
  );

  await db.run(
    sql`CREATE TABLE puzzle_content_publications(id TEXT PRIMARY KEY,owner_id TEXT,published_revision_id TEXT,status TEXT,updated_at TEXT,deleted_at TEXT)`
  );
  await db.run(
    sql`INSERT INTO puzzle_content_publications VALUES ('doc','bob','rev','published',NULL,NULL)`
  );
}

async function setup() {
  const db = await openFriendsDb();
  const nowMs = 1800000000000;
  await seedReports(db);
  const context = (actorId: string): QueryCtx => ({
    db: { query: (q) => db.query(retypeSql<Record<string, unknown>>(q)) },
    env: {
      actorId,
      accountId: actorId,
      isAnon: false,
      deviceId: 'phone',
      now: () => new Date(nowMs),
    },
  });
  const report = (
    target?: { kind: string; contentId: string },
    userId = 'bob'
  ) =>
    applyMutation({
      db,
      nowMs,
      server: true,
      actorId: 'alice',
      mutation: blockUserMutation,
      input: { blockId: 'block', userId, report: 'content', target },
    });
  const review = (decision: string, actorId = 'admin') =>
    applyMutation({
      db,
      nowMs,
      server: true,
      actorId,
      mutation: reviewReport,
      input: { reportId: 'managed-1', reviewKey: 'managed-2', decision },
    });
  return { db, context, report, review };
}
test('only admins can read and act on evidence and a decision cannot be replayed', async () => {
  const { db, context, report, review } = await setup();
  expect(await report({ kind: 'space', contentId: 'room' }, 'other')).toBe(
    'FRIENDS_NOT_FOUND'
  );
  expect(await report({ kind: 'space', contentId: 'room' })).toBe('ok');
  expect(await reportQueueRunner.authorize?.(context('bob'), {})).toBe(false);
  expect(await reportQueueRunner.authorize?.(context('admin'), {})).toBe(true);
  const result = await reportQueueRunner.run(context('admin'), {});
  expect('reports' in result).toBe(true);
  if ('reports' in result) {
    expect(Object.keys(result)).toEqual(['reports']);
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]).toMatchObject({
      evidence: 'Original',
      target_id: 'room',
    });
  }
  expect(JSON.stringify(result)).not.toContain('alice');
  expect(await review('remove', 'bob')).not.toBe('ok');
  expect(await review('remove')).toBe('ok');
  expect(
    await db.query(sql<{ title: string | null }>`SELECT title FROM spaces`)
  ).toEqual([{ title: null }]);
  expect(await review('dismiss')).toBe('REPORT_STALE');
  expect(await reportQueueRunner.run(context('admin'), {})).toEqual({
    reports: [],
  });
  expect(
    await db.query(
      sql<{ evidence: string | null }>`SELECT evidence FROM friends_reports`
    )
  ).toEqual([{ evidence: null }]);
});
test('a later space rename survives removal of earlier reported text', async () => {
  const { db, report, review } = await setup();
  expect(await report({ kind: 'space', contentId: 'room' })).toBe('ok');
  await db.run(sql`UPDATE spaces SET title='Replacement'`);
  expect(await review('remove')).toBe('ok');
  expect(
    await db.query(sql<{ title: string }>`SELECT title FROM spaces`)
  ).toEqual([{ title: 'Replacement' }]);
});
test('only the published edition can be reported and withdrawn', async () => {
  const { db, report, review } = await setup();
  expect(await report({ kind: 'puzzle', contentId: 'draft' })).toBe(
    'FRIENDS_NOT_FOUND'
  );
  expect(await report({ kind: 'puzzle', contentId: 'rev' })).toBe('ok');
  expect(await review('remove')).toBe('ok');
  expect(
    await db.query(
      sql<{
        status: string;
      }>`SELECT status FROM puzzle_content_publications UNION ALL SELECT status FROM puzzle_content_documents`
    )
  ).toEqual([{ status: 'withdrawn' }, { status: 'withdrawn' }]);
});

test('removed profiles receive a new moderated name and lose their avatar', async () => {
  const { db, report, review } = await setup();
  await db.run(sql`UPDATE profile SET avatar_config='old' WHERE id='bob'`);
  expect(await report()).toBe('ok');
  expect(await review('remove')).toBe('ok');
  const [row] = await db.query(
    sql<{
      username: string;
      avatar_config: string | null;
    }>`SELECT username,avatar_config FROM profile WHERE id='bob'`
  );
  expect(row?.username).not.toBe('bob');
  expect(row?.username.length).toBeGreaterThan(2);
  expect(row?.avatar_config).toBeNull();
});
test('resubmitting a report cannot clear an active restriction', async () => {
  const { db, report, review } = await setup();
  expect(await report()).toBe('ok');
  expect(await review('restrict')).toBe('ok');
  await db.run(
    sql`UPDATE friends_reports SET created_at='2020-01-01T00:00:00.000Z'`
  );
  expect(await report()).toBe('ok');
  expect(
    await db.query(
      sql<{ decision: string }>`SELECT decision FROM friends_reports`
    )
  ).toEqual([{ decision: 'restrict' }]);
});

test('a server-confirmed violation is removed and purged without a reviewer', async () => {
  const { db, report, review } = await setup();
  await db.run(sql`UPDATE profile SET username='send_nudes' WHERE id='bob'`);
  expect(await report()).toBe('ok');
  const [profile] = await db.query(
    sql<{ username: string }>`SELECT username FROM profile WHERE id='bob'`
  );
  expect(profile?.username).not.toBe('send_nudes');
  expect(profile?.username.length).toBeGreaterThan(2);
  expect(
    await db.query(
      sql<
        Record<string, unknown>
      >`SELECT decision,evidence,detail,review_key FROM friends_reports`
    )
  ).toEqual([
    { decision: 'remove', evidence: null, detail: null, review_key: null },
  ]);
  expect(await review('restrict')).toBe('REPORT_STALE');
});

test('legacy room titles and published puzzle descriptions are rechecked automatically', async () => {
  const room = await setup();
  await room.db.run(sql`UPDATE spaces SET title='https://example.org'`);
  expect(await room.report({ kind: 'space', contentId: 'room' })).toBe('ok');
  expect(
    await room.db.query(sql<{ title: string | null }>`SELECT title FROM spaces`)
  ).toEqual([{ title: null }]);
  const puzzle = await setup();
  await puzzle.db.run(
    sql`UPDATE puzzle_content_revisions SET description='message me on discord'`
  );
  expect(await puzzle.report({ kind: 'puzzle', contentId: 'rev' })).toBe('ok');
  expect(
    await puzzle.db.query(
      sql<{
        status: string;
      }>`SELECT status FROM puzzle_content_publications UNION ALL SELECT status FROM puzzle_content_documents`
    )
  ).toEqual([{ status: 'withdrawn' }, { status: 'withdrawn' }]);
});
