import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Clock } from '@pkgs/clock-shared-ts/types';
import type { Config } from './config';
import { catalogueAfterBuilds, usageChange, usageRow } from './plan';
import {
  isOwnedRedundant,
  leftoversInheriting,
  shadowsKeptIndex,
} from './redundancy';
import type {
  Candidate,
  DbPort,
  IndexInfo,
  OwnedMeta,
  PlanAction,
  UsageInfo,
} from './types';

export type Lease = {
  readonly owner: string;
  readonly renew: () => Promise<boolean>;
  readonly canUpdateMeta: () => Promise<boolean>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

type UsageHolds = {
  readonly usage: UsageInfo[];
  readonly refreshed: ReadonlySet<string>;
};

export async function refreshUsageHolds(
  writer: { readonly db: DbPort; readonly clock: Clock; readonly lease: Lease },
  notes: string[],
  desired: readonly Candidate[]
): Promise<UsageHolds> {
  const { db, clock, lease } = writer;
  const desiredNames = new Set<string>(desired.map((c) => c.name));
  const refreshed = new Set<string>();
  const metas = await db.readOwnedMeta();
  const usage = await db.readIndexUsage();
  const indexes = catalogueAfterBuilds(await db.introspectIndexes(), desired);
  for (let i = 0; i < metas.length; i++) {
    const m = present(metas[i], 'metas[i]');
    if (m.deprecatedAt == null) continue;
    const ix = indexes.find((x) => x.name === m.name);
    if (
      !ix?.isValid ||
      isOwnedRedundant(ix, indexes, desiredNames) ||
      shadowsKeptIndex(ix, indexes, desiredNames)
    ) {
      continue;
    }
    if (await refreshIfUsed({ db, clock, lease, notes, meta: m, usage })) {
      refreshed.add(m.name);
    }
  }
  return { usage, refreshed };
}

async function refreshIfUsed(args: {
  readonly lease: Lease;
  readonly db: DbPort;
  readonly clock: Clock;
  readonly notes: string[];
  readonly meta: OwnedMeta;
  readonly usage: readonly UsageInfo[];
}): Promise<boolean> {
  const { meta } = args;
  const row = usageRow(args.usage, meta.name);
  const change = usageChange(meta, row);
  if (change === 'untracked') {
    args.notes.push(
      `USAGE_UNTRACKED: ${meta.name} kept; this database cannot tell whether usage counters were reset`
    );
    return false;
  }
  if (change === 'unchanged') return false;
  if (!(await args.lease.canUpdateMeta())) return false;
  const scans = row?.scans ?? 0;
  args.notes.push(
    `USAGE_SINCE_DEPRECATION: ${meta.name} scans ${String(meta.usageAtDeprecation)}→${String(scans)} (${change === 'used' ? 'used' : 'stats reset'}); window refreshed`
  );
  await args.db.writeOwnedMeta({
    ...meta,
    deprecatedAt: args.clock.now(),
    usageAtDeprecation: scans,
    usageEpoch: row?.epoch ?? null,
  });
  return true;
}

function sameDropTarget(
  ix: IndexInfo,
  expected: IndexInfo | undefined
): boolean {
  return (
    !!expected &&
    ix.isOwned &&
    !ix.isPrimary &&
    !ix.isUnique &&
    ix.table === expected.table &&
    ix.predicate === expected.predicate &&
    ix.isValid === expected.isValid &&
    JSON.stringify(ix.columns) === JSON.stringify(expected.columns) &&
    JSON.stringify(ix.include) === JSON.stringify(expected.include)
  );
}

export async function dropStillSafe(args: {
  readonly lease: Lease;
  readonly db: DbPort;
  readonly clock: Clock;
  readonly config: Config;
  readonly notes: string[];
  readonly action: PlanAction;
  readonly desiredNames: ReadonlySet<string>;
  readonly restarted: ReadonlySet<string>;
}): Promise<boolean> {
  const indexes = await args.db.introspectIndexes();
  const name = args.action.name;
  const ix = indexes.find((x) => x.name === name);
  if (
    !ix ||
    args.desiredNames.has(name) ||
    !sameDropTarget(ix, args.action.expectedIndex)
  )
    return false;
  const meta = (await args.db.readOwnedMeta()).find((m) => m.name === name);
  const usage = await args.db.readIndexUsage();
  const elapsed = () =>
    meta?.deprecatedAt != null &&
    args.clock.now() - meta.deprecatedAt >=
      args.config.deprecationWindowDays * DAY_MS;
  const shadowing = shadowsKeptIndex(ix, indexes, args.desiredNames);
  const retired = () =>
    meta !== undefined &&
    elapsed() &&
    (shadowing || usageChange(meta, usageRow(usage, name)) === 'unchanged');
  if (isOwnedRedundant(ix, indexes, args.desiredNames)) {
    const heirs = leftoversInheriting(ix, indexes, args.desiredNames);
    return (
      heirs.length === 0 ||
      retired() ||
      heirs.some((heir) => args.restarted.has(heir.name))
    );
  }
  if (meta?.deprecatedAt == null) return false;
  if (!shadowing && (await refreshIfUsed({ ...args, meta, usage }))) {
    return false;
  }
  return retired();
}

export function withoutStaleDrops(
  actions: readonly PlanAction[],
  refreshed: ReadonlySet<string>,
  notes: string[]
): PlanAction[] {
  const live: PlanAction[] = [];
  for (let i = 0; i < actions.length; i++) {
    const action = present(actions[i], 'actions[i]');
    if (action.kind === 'drop' && refreshed.has(action.name)) {
      notes.push(`drop cancelled ${action.name}: used during retirement`);
      continue;
    }
    live.push(action);
  }
  return live;
}
