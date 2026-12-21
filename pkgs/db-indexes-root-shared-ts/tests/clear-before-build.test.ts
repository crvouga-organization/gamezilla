import { describe, expect, test } from 'bun:test';
import { fingerprintSql } from '@pkgs/db-indexes-root-shared-ts/fingerprint';
import { planIndexes } from '@pkgs/db-indexes-root-shared-ts/plan';
import { reconcileIndexes } from '@pkgs/db-indexes-root-shared-ts/reconcile';
import type {
  Candidate,
  IndexInfo,
  OwnedMeta,
  WorkloadManifest,
} from '@pkgs/db-indexes-root-shared-ts/types';
import { fixedClock, RECORDED_EPOCH, RecordingPort } from './recording-port';

const SQL = 'SELECT id FROM notes WHERE user_id = ?';
const MANIFEST: WorkloadManifest = {
  version: 1,
  queries: [
    {
      name: 'notes_by_user',
      hydrates: ['notes'],
      statements: [
        { index: 0, sql: SQL, fingerprint: fingerprintSql(SQL), weight: 1 },
      ],
    },
  ],
};
const TABLES = [{ name: 'notes', estimatedRows: 50_000 }];
const CLOCK = fixedClock(1_700_000_000_000);
const CONFIG = { minTableRows: 1 };

function invalidIndex(c: Candidate): IndexInfo {
  return {
    name: c.name,
    table: c.definition.table,
    columns: c.definition.columns.map((col) => col.name),
    include: [...c.definition.include],
    predicate: c.definition.predicate,
    isUnique: false,
    isPrimary: false,
    isValid: false,
    isOwned: true,
  };
}

function deprecatedMeta(c: Candidate): OwnedMeta {
  return {
    name: c.name,
    deprecatedAt: 0,
    usageAtDeprecation: 0,
    usageEpoch: RECORDED_EPOCH,
    payload: '{}',
  };
}

function columnsOf(c: Candidate): readonly string[] {
  return c.definition.columns.map((col) => col.name);
}

async function desiredForNotes(): Promise<readonly Candidate[]> {
  const first = await planIndexes({
    manifest: MANIFEST,
    db: new RecordingPort({
      tables: TABLES,
      usage: [],
      metas: [],
      indexes: [],
    }),
    clock: CLOCK,
    config: CONFIG,
  });
  return first.desired;
}

describe('deprecation is cleared before any build', () => {
  // regression: rebuild-keeps-stale-deprecation
  test('an invalid, deprecated notes(user_id) index is undeprecated before it is repaired and rebuilt', async () => {
    const desired = await desiredForNotes();
    expect(desired.map(columnsOf)).toEqual([['user_id']]);
    const { actions } = await planIndexes({
      manifest: MANIFEST,
      db: new RecordingPort({
        tables: TABLES,
        usage: [],
        indexes: desired.map(invalidIndex),
        metas: desired.map(deprecatedMeta),
      }),
      clock: CLOCK,
      config: CONFIG,
    });
    expect(actions.map((a) => a.kind)).toEqual([
      'clear_deprecation',
      'repair_invalid',
      'create',
    ]);
  });
});

test('obsolete invalid indexes are repaired without subsequent deprecation or retirement', async () => {
  const desired = await desiredForNotes();
  for (const metas of [[], desired.map(deprecatedMeta)]) {
    const db = new RecordingPort(
      { tables: TABLES, usage: [], indexes: desired.map(invalidIndex), metas },
      { mutable: true }
    );
    const report = await reconcileIndexes({
      manifest: { version: 1, queries: [] },
      db,
      clock: CLOCK,
      config: CONFIG,
      leaseOwner: 'test',
    });
    expect(report.plan.actions.map((a) => a.kind)).toEqual(['repair_invalid']);
    expect(db.writtenMeta).toEqual([]);
    expect(await db.introspectIndexes()).toEqual([]);
  }
});

test('a failed or deferred repair never counts a dependent create as successful', async () => {
  const desired = await desiredForNotes();
  for (const status of ['failed', 'deferred', 'ok'] as const) {
    const db = new RecordingPort(
      {
        tables: TABLES,
        usage: [],
        indexes: desired.map(invalidIndex),
        metas: [],
      },
      { mutable: true }
    );
    const execute = db.execute.bind(db);
    const attempts: string[] = [];
    db.execute = (action, deadline) =>
      new Promise((resolve) => {
        attempts.push(action.kind);
        if (action.kind === 'repair_invalid' && status !== 'ok') {
          resolve({ status, reason: 'locked' });
          return;
        }
        resolve(execute(action, deadline));
      });
    const report = await reconcileIndexes({
      manifest: MANIFEST,
      db,
      clock: CLOCK,
      config: CONFIG,
      leaseOwner: 'test',
    });
    expect(attempts).toEqual(
      status === 'ok' ? ['repair_invalid', 'create'] : ['repair_invalid']
    );
    expect(report.remaining.map((a) => a.kind)).toEqual(
      status === 'ok' ? [] : ['create']
    );
    expect(report.failed.length).toBe(status === 'failed' ? 1 : 0);
    expect(report.deferred.length).toBe(status === 'deferred' ? 1 : 0);
    expect((await db.introspectIndexes()).map((row) => row.isValid)).toEqual([
      status === 'ok',
    ]);
  }
});
