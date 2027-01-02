import type { Facts } from '@platform/policy-shared/facts';
import type { PermissionPolicy } from '@platform/policy-shared/policy';
import {
  ACCESS_RULES_ACTIVE,
  ClientConfigKey,
} from '@product/app-config-shared/client-config-keys';
import type { ClientConfigDbRow } from '@product/app-config-shared/parse-client-config';
import { parseClientConfigRows } from '@product/app-config-shared/parse-client-config';
import type { SubscriptionRow } from './access-facts';
import { governingSubscription, resolveAccessFacts } from './access-facts';
import { effectiveAccessPolicy, type RuleRow } from './access-rules';
import { parsePermissionPolicy } from './parse-permission-policy';
import type { AppLimit, AppPolicyKey } from './permission-catalog';
import { permissionRuleRows } from './permission-rules-query';

type Row = Record<string, unknown>;

export const ACCESS_CONFIG_KEYS = [
  ClientConfigKey.permissionPolicy,
  ClientConfigKey.billingEnabled,
  ClientConfigKey.billingGracePeriodMs,
  ACCESS_RULES_ACTIVE,
];

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function flagOrNull(value: unknown): number | boolean | null {
  return typeof value === 'number' || typeof value === 'boolean' ? value : null;
}

export function clientConfigRowsOf(rows: readonly Row[]): ClientConfigDbRow[] {
  return rows.flatMap((row) => {
    const id = row['id'];
    if (typeof id !== 'string') return [];
    return [
      {
        id,
        value: row['value'],
        deleted_at: textOrNull(row['deleted_at']),
      },
    ];
  });
}

export function subscriptionRowsOf(rows: readonly Row[]): SubscriptionRow[] {
  return rows.map((row) => ({
    status: textOrNull(row['status']),
    current_period_end: textOrNull(row['current_period_end']),
    cancel_at_period_end: flagOrNull(row['cancel_at_period_end']),
    confirmed_at: textOrNull(row['confirmed_at']),
  }));
}

export const ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT = 50;

const ACCESS_CONFIG_KEY_SET: ReadonlySet<string> = new Set(ACCESS_CONFIG_KEYS);

export function accessConfigRowsFromAll(
  rows: readonly Row[]
): readonly ClientConfigDbRow[] {
  return clientConfigRowsOf(rows).filter(
    (row) =>
      ACCESS_CONFIG_KEY_SET.has(row.id) &&
      (row.deleted_at === null || row.deleted_at === undefined)
  );
}

export function accessRulesActive(rows: readonly ClientConfigDbRow[]): boolean {
  return rows.some(
    (r) => r.id === ACCESS_RULES_ACTIVE && r.deleted_at === null
  );
}

type ParsedConfigSnapshot = {
  readonly policy: PermissionPolicy<AppPolicyKey, AppLimit>;
  readonly config: ReturnType<typeof parseClientConfigRows>;
};

const parsedConfigSnapshots = new WeakMap<
  readonly ClientConfigDbRow[],
  ParsedConfigSnapshot
>();

export function parsedConfigOf(
  rows: readonly ClientConfigDbRow[]
): ParsedConfigSnapshot {
  const cached = parsedConfigSnapshots.get(rows);
  if (cached !== undefined) return cached;
  const row = rows.find((r) => r.id === ClientConfigKey.permissionPolicy);
  const parsed: ParsedConfigSnapshot = {
    policy: parsePermissionPolicy(row === undefined ? null : row.value),
    config: parseClientConfigRows(rows),
  };
  parsedConfigSnapshots.set(rows, parsed);
  return parsed;
}

export type AccessSnapshot = {
  readonly policy: PermissionPolicy<AppPolicyKey, AppLimit>;
  readonly facts: Facts;
};

function updatedAtKey(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString();
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function compareSubscriptionRecency(a: Row, b: Row): number {
  const ua = updatedAtKey(a['updated_at']);
  const ub = updatedAtKey(b['updated_at']);
  if (ua !== ub) {
    if (ua === null) return 1;
    if (ub === null) return -1;
    return ua > ub ? -1 : 1;
  }
  const ia = String(a['id'] ?? '');
  const ib = String(b['id'] ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

export function activeSubscriptions(rows: readonly Row[]) {
  return rows
    .filter(
      (row) => row['deleted_at'] === null || row['deleted_at'] === undefined
    )
    .sort(compareSubscriptionRecency)
    .slice(0, ACCOUNT_SUBSCRIPTIONS_CACHE_LIMIT);
}

export type AccessSnapshotInputs = {
  readonly configRows: readonly ClientConfigDbRow[];
  readonly accountId: string | null;
  readonly synthetic?: boolean;
  readonly subscriptions: readonly SubscriptionRow[];
  readonly nowMs: number;
  readonly confirmedAtMs?: number | null;
};

export function accessWithRules(
  args: AccessSnapshotInputs,
  rules: readonly RuleRow[]
): AccessSnapshot {
  const { policy: basePolicy, config } = parsedConfigOf(args.configRows);
  const { accountId, nowMs } = args;
  const policy = effectiveAccessPolicy(
    basePolicy,
    rules,
    accountId,
    nowMs
  ).policy;
  return {
    policy,
    facts: resolveAccessFacts({
      signedIn: accountId !== null,
      accountId,
      ...(args.synthetic === undefined ? {} : { synthetic: args.synthetic }),
      subscription: governingSubscription(args.subscriptions),
      nowMs: args.nowMs,
      graceMs: config.billing_grace_period_ms,
      confirmedAtMs:
        args.confirmedAtMs === undefined ? args.nowMs : args.confirmedAtMs,
      billingEnabled: config.billing_enabled,
    }),
  };
}

export function accessFromSnapshot(
  tables: ReadonlyMap<string, ReadonlyMap<string, Row>>,
  accountId: string | null,
  nowMs: number
): AccessSnapshot {
  const live = (table: string) =>
    Array.from(tables.get(table)?.values() ?? []).filter(
      (row) => row['deleted_at'] === null
    );
  const configRows = accessConfigRowsFromAll(live('client_config'));
  const subscriptions =
    accountId === null
      ? []
      : subscriptionRowsOf(
          activeSubscriptions(
            live('billing_subscriptions').filter(
              (row) => row['account_id'] === accountId
            )
          )
        );
  const rules = accessRulesActive(configRows)
    ? permissionRuleRows(live('permissions_rules'))
    : [];
  return accessWithRules(
    { accountId, configRows, subscriptions, nowMs },
    rules
  );
}
