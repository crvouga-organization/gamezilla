import { expect } from 'bun:test';
import { BILLING_TABLES } from '@libs/billing-shared-ts/tables';
import { FRIENDS_TABLES } from '@libs/friends-shared-ts/tables';
import { openConformanceDb } from '@libs/permissions-shared-ts/world';
import { PROFILE_TABLES } from '@libs/profile-shared-ts/tables';
import { matchmakingOwners } from '@pkgs/matchmaking-sql-shared-ts/tables';
import { reconcileOutbox } from '@pkgs/outbox-shared-ts/reconcile';
import sql from '@pkgs/sql-root-shared-ts/sql';
import {
  type ContentRules,
  type MutationEnv,
  MutationError,
} from '@pkgs/sync-engine-shared-ts/mutations-types';

export const ALICE = '11111111-1111-4111-8111-111111111111';
export const BOB = '22222222-2222-4222-8222-222222222222';
export const CARA = '33333333-3333-4333-8333-333333333333';
export const NOW = '2026-12-20T12:00:00.000Z';

const testContentRules: ContentRules = {
  checkWrite(_kind, text) {
    return text.includes('BAD')
      ? { allowed: false, reason: 'policy' }
      : { allowed: true };
  },
};

export function createIdGenerator(prefix = 'id'): () => string {
  const counter = { value: 0 };
  return () => {
    counter.value += 1;
    return `${prefix}-${counter.value}`;
  };
}

export function serverEnv(
  actorId: string,
  createId = createIdGenerator(actorId),
  nowIso = NOW
): MutationEnv {
  const date = new Date(nowIso);
  return {
    actorId,
    deviceId: actorId,
    accountId: actorId,
    isAnon: false,
    now: () => date,
    serverNow: () => date,
    createId,
    contentRules: testContentRules,
  };
}

export async function openFriendsTestDb() {
  const db = await openConformanceDb([
    ...FRIENDS_TABLES,
    ...PROFILE_TABLES,
    ...BILLING_TABLES,
    matchmakingOwners,
  ]);
  await reconcileOutbox(db);
  await db.run(sql`
    CREATE TABLE IF NOT EXISTS spaces (
      id TEXT PRIMARY KEY,
      host_account_id TEXT,
      title TEXT,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE IF NOT EXISTS puzzle_content_documents (
      id TEXT PRIMARY KEY,
      owner_id TEXT,
      published_revision_id TEXT,
      status TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE IF NOT EXISTS puzzle_content_publications (
      id TEXT PRIMARY KEY,
      owner_id TEXT,
      published_revision_id TEXT,
      status TEXT,
      deleted_at TEXT
    )
  `);
  await db.run(sql`
    CREATE TABLE IF NOT EXISTS puzzle_content_revisions (
      id TEXT PRIMARY KEY,
      document_id TEXT,
      owner_id TEXT,
      title TEXT,
      description TEXT,
      deleted_at TEXT
    )
  `);
  return db;
}

export async function expectMutationCode(
  work: () => Promise<unknown>,
  code: string
): Promise<void> {
  try {
    await work();
  } catch (err) {
    if (err instanceof MutationError) {
      expect(err.code).toBe(code);
      return;
    }
    throw err;
  }
  throw new Error(`Expected MutationError(${code})`);
}
