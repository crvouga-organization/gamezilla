import { describe, expect, test } from 'bun:test';
import { reconcileIndexes } from '@pkgs/db-indexes-root-shared-ts/reconcile';
import type {
  ActionResult,
  IndexInfo,
  OwnedIndexName,
  OwnedMeta,
  PlanAction,
  UsageInfo,
  WorkloadManifest,
} from '@pkgs/db-indexes-root-shared-ts/types';
import { asOwnedIndexName } from '@pkgs/db-indexes-root-shared-ts/types';
import {
  fixedClock,
  RECORDED_EPOCH,
  RecordingPort,
  type RecordingPortSeed,
} from './recording-port';

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_QUERIES: WorkloadManifest = { version: 1, queries: [] };
const STALE_A = asOwnedIndexName('autoidx_notes_aaaaaaaa');
const STALE_B = asOwnedIndexName('autoidx_notes_bbbbbbbb');

function ownedIndex(name: string, column: string): IndexInfo {
  return {
    name,
    table: 'notes',
    columns: [column],
    include: [],
    predicate: null,
    isUnique: false,
    isPrimary: false,
    isValid: true,
    isOwned: true,
  };
}

function retiredMeta(name: OwnedIndexName, epoch: string | null): OwnedMeta {
  return {
    name,
    deprecatedAt: 0,
    usageAtDeprecation: 0,
    usageEpoch: epoch,
    payload: '{}',
  };
}

function quietUsage(name: string, epoch: string | null): UsageInfo {
  return { name, scans: 0, epoch };
}

function twoRetiredSeed(epoch: string | null): RecordingPortSeed {
  return {
    indexes: [
      ownedIndex(STALE_A, 'user_id'),
      ownedIndex(STALE_B, 'created_at'),
    ],
    tables: [{ name: 'notes', estimatedRows: 50_000 }],
    usage: [quietUsage(STALE_A, epoch), quietUsage(STALE_B, epoch)],
    metas: [retiredMeta(STALE_A, epoch), retiredMeta(STALE_B, epoch)],
  };
}

class LeaseStolenAfterFirstAction extends RecordingPort {
  override async execute(
    action: PlanAction,
    deadline: number
  ): Promise<ActionResult> {
    const result = await super.execute(action, deadline);
    this.seizeLease('reconcile-other');
    return result;
  }
}

function reconcileAt(db: RecordingPort, day: number, leaseOwner: string) {
  return reconcileIndexes({
    manifest: NO_QUERIES,
    db,
    clock: fixedClock(day * DAY_MS),
    deadlineMs: 60_000,
    leaseOwner,
  });
}

describe('reconcile lease', () => {
  test('a reconciler that cannot take the lease executes nothing', async () => {
    const db = new RecordingPort({
      ...twoRetiredSeed(RECORDED_EPOCH),
      leaseHeldBy: 'reconcile-other',
    });
    const report = await reconcileAt(db, 31, 'reconcile-me');
    expect(db.executed).toEqual([]);
    expect(db.writtenMeta).toEqual([]);
    expect(report.completed).toEqual([]);
    expect(report.remaining.length).toBeGreaterThan(0);
    expect(report.notes).toContain(
      'lease held by another reconciler: nothing executed'
    );
  });

  test('a reconciler that loses its lease mid-run stops before the next action', async () => {
    const db = new LeaseStolenAfterFirstAction(twoRetiredSeed(RECORDED_EPOCH), {
      mutable: true,
    });
    const report = await reconcileAt(db, 31, 'reconcile-me');
    expect(db.executed).toHaveLength(1);
    expect(db.writtenMeta).toEqual([]);
    expect(report.completed).toHaveLength(1);
    expect(report.remaining).toHaveLength(1);
    expect(report.notes).toContain('lease lost: another reconciler took over');
  });

  test('the lease is released when a run ends so the next reconciler can start', async () => {
    const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH), {
      mutable: true,
    });
    await reconcileAt(db, 31, 'reconcile-me');
    expect(await db.holdReconcileLease('reconcile-next', 60_000)).toBe(true);
  });
});

describe('untracked usage statistics', () => {
  test('a retired index is kept when the database cannot tell whether its counters were reset', async () => {
    const db = new RecordingPort(twoRetiredSeed(null), { mutable: true });
    const report = await reconcileAt(db, 365, 'reconcile-me');
    expect(db.executed.filter((a) => a.kind === 'drop')).toEqual([]);
    expect(
      report.notes.filter((n) => n.startsWith('USAGE_UNTRACKED:'))
    ).toHaveLength(2);
  });
});

test('an exception during planning releases only a lease acquired by this run', async () => {
  for (const owner of [null, 'another']) {
    const error = new Error('catalog unavailable');
    const releases: string[] = [];
    const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH));
    const release = db.releaseReconcileLease.bind(db);
    db.introspectIndexes = () => Promise.reject(error);
    db.releaseReconcileLease = async (id) => {
      releases.push(id);
      await release(id);
    };
    if (owner) db.seizeLease(owner);
    await expect(reconcileAt(db, 31, 'first')).rejects.toBe(error);
    expect(releases).toEqual(owner ? [] : ['first']);
    expect(await db.holdReconcileLease('next', 60000)).toBe(!owner);
  }
});

test('a lease lost during the final catalog read prevents the drop', async () => {
  const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH));
  const inspect = db.introspectIndexes.bind(db);
  let reads = 0;
  db.introspectIndexes = () =>
    new Promise((resolve) => {
      if (++reads === 3) db.seizeLease('another');
      resolve(inspect());
    });
  const report = await reconcileAt(db, 31, 'first');
  expect(db.executed).toEqual([]);
  expect(db.writtenMeta).toEqual([]);
  expect(report.remaining).toHaveLength(2);
  expect(await db.holdReconcileLease('third', 100)).toBe(false);
});

test('replacement indexes never inherit a retired index drop', async () => {
  for (const change of [
    { isUnique: true },
    { isPrimary: true },
    { isOwned: false },
    { table: 'other' },
    { columns: ['other'] },
    { include: ['other'] },
    { predicate: 'active = 1' },
    { isValid: false },
  ]) {
    const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH));
    const inspect = db.introspectIndexes.bind(db);
    let reads = 0;
    db.introspectIndexes = async () => {
      const indexes = await inspect();
      if (++reads < 3) return indexes;
      return indexes.map((row) => ({ ...row, ...change }));
    };
    const report = await reconcileAt(db, 31, 'first');
    expect(db.executed).toEqual([]);
    expect(report.completed).toEqual([]);
    expect(
      report.notes.filter((note) => note.startsWith('drop cancelled'))
    ).toHaveLength(2);
  }
});

test('lease loss during a usage refresh prevents retirement metadata writes', async () => {
  const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH));
  const usage = db.readIndexUsage.bind(db);
  let reads = 0;
  db.readIndexUsage = async () => {
    const rows = await usage();
    if (++reads === 1) return rows;
    db.seizeLease('another');
    return rows.map((row) => ({ ...row, scans: 1 }));
  };
  const report = await reconcileAt(db, 31, 'first');
  expect(db.writtenMeta).toEqual([]);
  expect(report.remaining).toHaveLength(2);
  expect(report.notes).toContain('lease lost: another reconciler took over');
});

test('a transient lease loss invalidates the plan even if the lease becomes free again', async () => {
  const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH));
  const hold = db.holdReconcileLease.bind(db);
  const usage = db.readIndexUsage.bind(db);
  let holds = 0;
  let reads = 0;
  db.holdReconcileLease = (owner, ttl) =>
    new Promise((resolve) => {
      resolve(++holds === 2 ? false : hold(owner, ttl));
    });
  db.readIndexUsage = async () => {
    const values = await usage();
    if (++reads === 2) return values.map((row) => ({ ...row, scans: 5 }));
    return values;
  };
  const report = await reconcileAt(db, 31, 'first');
  expect(db.executed).toEqual([]);
  expect(db.writtenMeta).toEqual([]);
  expect(report.remaining).toHaveLength(2);
  expect(holds).toBe(2);
});

test('invalid time limits are refused before acquiring a lease', async () => {
  const db = new RecordingPort(twoRetiredSeed(RECORDED_EPOCH));
  let attempts = 0;
  db.holdReconcileLease = () =>
    new Promise((resolve) => {
      attempts++;
      resolve(true);
    });
  const args = {
    manifest: NO_QUERIES,
    db,
    leaseOwner: 'first',
    clock: fixedClock(31 * DAY_MS),
  };
  for (const deadlineMs of [
    Number.NaN,
    Infinity,
    0,
    -10,
    1.5,
    Number.MAX_SAFE_INTEGER,
  ])
    await expect(reconcileIndexes({ ...args, deadlineMs })).rejects.toThrow();
  for (const config of [
    { leaseMarginMs: -1 },
    { createEstimatedMs: Infinity },
    { dropEstimatedMs: -1 },
    { metaEstimatedMs: Number.NaN },
  ])
    await expect(reconcileIndexes({ ...args, config })).rejects.toThrow();
  expect(attempts).toBe(0);
});
