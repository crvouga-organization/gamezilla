import { present } from '@pkgs/assert-root-shared-ts/present';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import { parseWithNodeSqlParser } from '@pkgs/db-indexes-root-shared-ts/parse-node-sql';
import type {
  ActionResult,
  Candidate,
  DbPort,
  Eval,
  IndexInfo,
  OwnedMeta,
  ParsedStatement,
  PlanAction,
  Stmt,
  TableInfo,
  UsageInfo,
} from '@pkgs/db-indexes-root-shared-ts/types';

export type RecordingPortSeed = {
  readonly indexes: readonly IndexInfo[];
  readonly tables: readonly TableInfo[];
  readonly usage: readonly UsageInfo[];
  readonly metas: readonly OwnedMeta[];
  readonly evals?: ReadonlyMap<string, Eval>;
  readonly defaultImprovement?: number;
  readonly leaseHeldBy?: string;
};

export const RECORDED_EPOCH = 'recorded-stats-1';

export class RecordingPort implements DbPort {
  private indexes: IndexInfo[];
  private tables: TableInfo[];
  private usage: UsageInfo[];
  private metas: OwnedMeta[];
  private readonly evals: Map<string, Eval>;
  private readonly defaultImprovement: number;
  private readonly mutable: boolean;
  private leaseOwner: string | null;
  readonly executed: PlanAction[] = [];
  readonly writtenMeta: OwnedMeta[] = [];

  constructor(seed: RecordingPortSeed, opts?: { readonly mutable?: boolean }) {
    assert.ok(seed.tables.length > 0 || seed.indexes.length === 0, 'seed ok');
    this.indexes = seed.indexes.map((i) => ({ ...i }));
    this.tables = seed.tables.map((t) => ({ ...t }));
    this.usage = seed.usage.map((u) => ({ ...u }));
    this.metas = seed.metas.map((m) => ({ ...m }));
    this.evals = new Map(seed.evals ?? []);
    this.defaultImprovement =
      opts?.mutable === true ? 10 : (seed.defaultImprovement ?? 10);
    this.mutable = opts?.mutable === true;
    this.leaseOwner = seed.leaseHeldBy ?? null;
  }

  holdReconcileLease(owner: string, _ttlMs: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (this.leaseOwner !== null && this.leaseOwner !== owner) {
        resolve(false);
        return;
      }
      this.leaseOwner = owner;
      resolve(true);
    });
  }

  releaseReconcileLease(owner: string): Promise<void> {
    if (this.leaseOwner === owner) this.leaseOwner = null;
    return Promise.resolve();
  }

  seizeLease(owner: string): void {
    this.leaseOwner = owner;
  }

  parseStatement(sql: string): ParsedStatement {
    return parseWithNodeSqlParser(sql, 'Sqlite');
  }

  introspectIndexes(): Promise<IndexInfo[]> {
    return new Promise<IndexInfo[]>((resolve) => {
      resolve(this.indexes.map((i) => ({ ...i })));
    });
  }

  introspectTables(): Promise<TableInfo[]> {
    return new Promise<TableInfo[]>((resolve) => {
      resolve(this.tables.map((t) => ({ ...t })));
    });
  }

  readIndexUsage(): Promise<UsageInfo[]> {
    return new Promise<UsageInfo[]>((resolve) => {
      resolve(this.usage.map((u) => ({ ...u })));
    });
  }

  readOwnedMeta(): Promise<OwnedMeta[]> {
    return new Promise<OwnedMeta[]>((resolve) => {
      resolve(this.metas.map((m) => ({ ...m })));
    });
  }

  writeOwnedMeta(m: OwnedMeta): Promise<void> {
    this.writtenMeta.push(m);
    if (!this.mutable) return Promise.resolve();
    const idx = this.metas.findIndex((x) => x.name === m.name);
    if (m.payload.length === 0 && m.deprecatedAt == null) {
      if (idx >= 0) this.metas.splice(idx, 1);
      return Promise.resolve();
    }
    if (idx >= 0) this.metas[idx] = m;
    else this.metas.push(m);
    return Promise.resolve();
  }

  evaluateCandidates(
    _stmts: readonly Stmt[],
    cands: readonly Candidate[]
  ): Promise<Eval[]> {
    return new Promise<Eval[]>((resolve) => {
      const out: Eval[] = [];
      for (const item of cands) {
        const c = present(item, 'cands[i]');
        const canned = this.evals.get(c.name);
        if (canned !== undefined) {
          out.push(canned);
          continue;
        }
        const improvement = this.defaultImprovement;
        out.push({
          candidateName: c.name,
          improvement,
          baselineCost: 1000,
          withIndexCost: 1000 / Math.max(improvement, 0.001),
          lowConfidence: false,
        });
      }
      resolve(out);
    });
  }

  execute(action: PlanAction, _deadline: number): Promise<ActionResult> {
    return new Promise<ActionResult>((resolve) => {
      this.executed.push(action);
      if (!this.mutable) {
        resolve({ status: 'ok' });
        return;
      }
      if (action.kind === 'create' && action.definition !== null) {
        this.indexes.push({
          name: action.name,
          table: action.definition.table,
          columns: action.definition.columns.map((c) => c.name),
          include: [...action.definition.include],
          predicate: action.definition.predicate,
          isUnique: false,
          isPrimary: false,
          isValid: true,
          isOwned: true,
        });
      }
      if (action.kind === 'drop' || action.kind === 'repair_invalid') {
        this.indexes = this.indexes.filter((i) => i.name !== action.name);
      }
      resolve({ status: 'ok' });
    });
  }
}

export function fixedClock(now: number): Clock {
  assert.ok(Number.isFinite(now), 'now finite');
  return { now: () => now };
}
