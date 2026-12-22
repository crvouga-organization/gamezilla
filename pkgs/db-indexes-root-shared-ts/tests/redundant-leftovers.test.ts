import { expect, test } from 'bun:test';
import { fingerprintSql } from '@pkgs/db-indexes-root-shared-ts/fingerprint';
import { planIndexes } from '@pkgs/db-indexes-root-shared-ts/plan';
import { reconcileIndexes } from '@pkgs/db-indexes-root-shared-ts/reconcile';
import type {
  AccessPath,
  IndexInfo,
  OwnedMeta,
  UsageInfo,
  WorkloadManifest,
} from '@pkgs/db-indexes-root-shared-ts/types';
import { asOwnedIndexName } from '@pkgs/db-indexes-root-shared-ts/types';
import { fixedClock, RECORDED_EPOCH, RecordingPort } from './recording-port';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 100 * DAY_MS;
const A = 'autoidx_notes_0000000a';
const B = 'autoidx_notes_0000000b';
const CONFIG = { minTableRows: 0, requireEvalImprovement: false };

function index(
  name: string,
  columns: readonly string[],
  overrides: Partial<IndexInfo> = {}
): IndexInfo {
  return {
    name,
    table: 'notes',
    columns,
    include: [],
    predicate: null,
    isUnique: false,
    isPrimary: false,
    isValid: true,
    isOwned: name.startsWith('autoidx_'),
    ...overrides,
  };
}

const PRIMARY_KEY = index('notes_pkey', ['id'], {
  isUnique: true,
  isPrimary: true,
});

type Scene = {
  readonly indexes: readonly IndexInfo[];
  readonly lookups?: readonly (readonly string[])[];
  readonly retiringDays?: Readonly<Record<string, number>>;
  readonly used?: readonly string[];
  readonly usedAfterPlanning?: string;
};

class LookupPort extends RecordingPort {
  private usageReads = 0;

  constructor(private readonly scene: Scene) {
    super({
      indexes: [PRIMARY_KEY, ...scene.indexes],
      tables: [{ name: 'notes', estimatedRows: 50_000 }],
      usage: scene.indexes.map(
        (ix): UsageInfo => ({
          name: ix.name,
          scans: scene.used?.includes(ix.name) === true ? 9 : 5,
          epoch: RECORDED_EPOCH,
        })
      ),
      metas: Object.entries(scene.retiringDays ?? {}).map(
        ([name, days]): OwnedMeta => ({
          name: asOwnedIndexName(name),
          deprecatedAt: NOW - days * DAY_MS,
          usageAtDeprecation: 5,
          usageEpoch: RECORDED_EPOCH,
          payload: '{}',
        })
      ),
    });
  }

  override async readIndexUsage(): Promise<UsageInfo[]> {
    this.usageReads += 1;
    const usage = await super.readIndexUsage();
    if (this.usageReads <= 2) return usage;
    return usage.map((row) =>
      row.name === this.scene.usedAfterPlanning ? { ...row, scans: 9 } : row
    );
  }

  override parseStatement(sql: string) {
    const equality = this.scene.lookups?.[Number(sql.slice('SELECT '.length))];
    if (equality === undefined) throw new Error(`unknown statement ${sql}`);
    const path: AccessPath = {
      table: 'notes',
      equality,
      range: [],
      orderBy: [],
      selectList: [],
      partialPredicate: null,
    };
    return { ok: true, tables: ['notes'], paths: [path] };
  }
}

function manifestOf(scene: Scene): WorkloadManifest {
  return {
    version: 1,
    queries: (scene.lookups ?? []).map((_, i) => {
      const sql = `SELECT ${String(i)}`;
      return {
        name: `q${String(i)}`,
        hydrates: [],
        statements: [
          { index: 0, sql, fingerprint: fingerprintSql(sql), weight: 1 },
        ],
      };
    }),
  };
}

async function planned(scene: Scene): Promise<readonly string[]> {
  const plan = await planIndexes({
    manifest: manifestOf(scene),
    db: new LookupPort(scene),
    clock: fixedClock(NOW),
    config: CONFIG,
  });
  return plan.actions.map((action) => `${action.kind} ${action.name}`);
}

test('an index led by the primary key is dropped at once while it is still scanned', async () => {
  const scene = { indexes: [index(A, ['id', 'owner_id'])], used: [A] };
  expect(await planned(scene)).toEqual([`drop ${A}`]);
});

test('a primary-key suffix does not keep a copy of a declared index', async () => {
  const scene = {
    indexes: [index(A, ['owner_id', 'id']), index('ix_owner', ['owner_id'])],
    used: [A],
  };
  expect(await planned(scene)).toEqual([`drop ${A}`]);
});

test('of two equal leftovers exactly one is dropped and the other starts its window', async () => {
  const scene = { indexes: [index(A, ['owner_id']), index(B, ['owner_id'])] };
  expect(await planned(scene)).toEqual([`deprecate ${A}`, `drop ${B}`]);
});

test('a used narrow leftover hands its window to the wide leftover that covers it', async () => {
  const scene = {
    indexes: [index(A, ['owner_id']), index(B, ['owner_id', 'at'])],
    retiringDays: { [A]: 40, [B]: 40 },
    used: [A],
  };
  expect(await planned(scene)).toEqual([`deprecate ${B}`, `drop ${A}`]);
});

test('a scan never restarts the window of a leftover that starts with a kept index', async () => {
  const scene = {
    indexes: [index(A, ['owner_id', 'at']), index('ix_owner', ['owner_id'])],
    used: [A],
  };
  expect(await planned({ ...scene, retiringDays: { [A]: 29 } })).toEqual([]);
  expect(await planned({ ...scene, retiringDays: { [A]: 30 } })).toEqual([
    `drop ${A}`,
  ]);
});

test('a lookup reuses a wider existing index instead of building a copy of its prefix', async () => {
  const scene = {
    indexes: [index(A, ['owner_id', 'at'])],
    lookups: [['owner_id']],
    retiringDays: { [A]: 5 },
  };
  expect(await planned(scene)).toEqual([`clear_deprecation ${A}`]);
});

test('a use between planning and the drop keeps a leftover whose cover did not restart', async () => {
  const scene = {
    indexes: [index(A, ['owner_id']), index(B, ['owner_id', 'at'])],
    retiringDays: { [A]: 40, [B]: 10 },
    usedAfterPlanning: A,
  };
  const db = new LookupPort(scene);
  const report = await reconcileIndexes({
    leaseOwner: 'test-reconciler',
    manifest: manifestOf(scene),
    db,
    clock: fixedClock(NOW),
    config: CONFIG,
    deadlineMs: 60_000,
  });
  expect(report.plan.actions.map((action) => action.kind)).toEqual(['drop']);
  expect(db.executed).toEqual([]);
});
