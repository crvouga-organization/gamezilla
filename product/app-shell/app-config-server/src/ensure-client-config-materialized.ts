import type { Clock } from '@platform/clock-shared/types';
import { isEqual } from '@platform/equal-shared/is-equal';
import type { SqlClient } from '@platform/sql-client-shared/interface';
import {
  bumpRequestReadVersion,
  requestReadSharing,
} from '@platform/sql-client-shared/statement-cache';
import {
  numberedTransaction,
  type RaisedNumbers,
} from '@platform/sync-engine-server/numbered-transaction';
import { changesTo } from '@platform/sync-engine-shared/owner-changes';
import type { ClientConfigKeyId } from '@product/app-config-shared/client-config-keys';
import {
  CLIENT_CONFIG_KEYS,
  ClientConfigKey,
  MEMBERSHIP_RULES_ACTIVE,
} from '@product/app-config-shared/client-config-keys';
import type { FeatureFlagOverrides } from '@product/app-config-shared/feature-flags';
import { clientConfigChannels } from '@product/app-config-shared/sync-topics';
import {
  ClientConfigRepository,
  type ClientConfigStoredRow,
} from './client-config-repository';

type ProductSettings = {
  readonly google: boolean;
  readonly apple: boolean;
  readonly billing: boolean;
  readonly tts: boolean;
  readonly googleWebClientId: string | null;
  readonly pubsubUrl: string | null;
  readonly billingGracePeriodMs: number;
  readonly featureFlags?: FeatureFlagOverrides;
};

export type DesiredClientConfig =
  | ({ readonly kind: 'product' } & ProductSettings)
  | { readonly kind: 'admin'; readonly permissionPolicy: unknown }
  | ({
      readonly kind: 'complete';
      readonly permissionPolicy: unknown;
    } & ProductSettings);

type DesiredRow = {
  readonly id: ClientConfigKeyId;
  readonly value: unknown;
};

function trimOrNull(raw: string | null): string | null {
  if (raw === null) return null;
  const t = raw.trim();
  return t.length > 0 ? t : null;
}

function buildDesiredRows(desired: DesiredClientConfig): readonly DesiredRow[] {
  const policy: DesiredRow[] =
    desired.kind === 'product'
      ? []
      : [
          {
            id: ClientConfigKey.permissionPolicy,
            value: desired.permissionPolicy,
          },
        ];
  if (desired.kind === 'admin') return policy;
  return [
    ...policy,
    {
      id: ClientConfigKey.googleEnabled,
      value: desired.google,
    },
    {
      id: ClientConfigKey.appleEnabled,
      value: desired.apple,
    },
    {
      id: ClientConfigKey.googleWebClientId,
      value: trimOrNull(desired.googleWebClientId),
    },
    {
      id: ClientConfigKey.billingEnabled,
      value: desired.billing,
    },
    {
      id: ClientConfigKey.ttsEnabled,
      value: desired.tts,
    },
    {
      id: ClientConfigKey.pubsubUrl,
      value: trimOrNull(desired.pubsubUrl),
    },
    {
      id: ClientConfigKey.billingGracePeriodMs,
      value: desired.billingGracePeriodMs,
    },
    {
      id: ClientConfigKey.featureFlags,
      value: desired.featureFlags ?? {},
    },
  ];
}

function snapshotForCompare(
  rows: readonly { id: string; value: unknown }[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const row of rows) {
    out[row.id] = row.value ?? null;
  }
  return out;
}

const MAX_MATERIALIZE_ATTEMPTS = 8;

function isRetryableConflict(cause: unknown): boolean {
  const code =
    typeof cause === 'object' && cause !== null && 'code' in cause
      ? cause.code
      : null;
  return code === '40001' || code === '40P01';
}

function storedRowsOf(
  rows: readonly Record<string, unknown>[]
): readonly ClientConfigStoredRow[] {
  return rows.flatMap((row) => {
    const id = row['id'];
    if (typeof id !== 'string') return [];
    const deletedAt = row['deleted_at'];
    return [
      {
        id,
        value: row['value'],
        deleted_at:
          deletedAt instanceof Date
            ? deletedAt.toISOString()
            : typeof deletedAt === 'string'
              ? deletedAt
              : null,
      },
    ];
  });
}

function liveStoredSnapshot(
  rows: readonly { id: string; value: unknown; deleted_at: string | null }[]
): Record<string, unknown> {
  return snapshotForCompare(rows.filter((r) => r.deleted_at === null));
}

export type MaterializedClientConfig =
  | { readonly updated: false }
  | { readonly updated: true; readonly numbers: RaisedNumbers };

export class EnsureClientConfigMaterialized {
  constructor(
    private readonly db: SqlClient,
    private readonly clock: Clock
  ) {}

  async execute(
    desired: DesiredClientConfig
  ): Promise<MaterializedClientConfig> {
    for (let attempt = 0; attempt < MAX_MATERIALIZE_ATTEMPTS - 1; attempt++) {
      try {
        return await this.materialize(desired);
      } catch (cause) {
        if (!isRetryableConflict(cause)) throw cause;
      }
    }
    return this.materialize(desired);
  }

  private async materialize(
    desired: DesiredClientConfig
  ): Promise<MaterializedClientConfig> {
    const desiredRows = buildDesiredRows(desired);
    const all = storedRowsOf(
      await requestReadSharing.shareRows(
        this.db,
        'access',
        'client_config:all',
        () => new ClientConfigRepository(this.db, this.clock).listAll()
      )
    );
    const stored = all.filter((row) => {
      if (row.id === MEMBERSHIP_RULES_ACTIVE) return false;
      if (desired.kind === 'admin')
        return row.id === ClientConfigKey.permissionPolicy;
      if (desired.kind === 'product')
        return row.id !== ClientConfigKey.permissionPolicy;
      return true;
    });
    if (isEqual(liveStoredSnapshot(stored), snapshotForCompare(desiredRows))) {
      return { updated: false };
    }

    const known = new Set<string>(CLIENT_CONFIG_KEYS);

    try {
      const { numbers } = await numberedTransaction(
        this.db,
        async (tx) => {
          const repo = new ClientConfigRepository(tx, this.clock);
          const writes: Promise<unknown>[] = desiredRows.map((row) =>
            repo.upsert({ id: row.id, value: row.value })
          );
          for (const row of stored) {
            if (known.has(row.id)) continue;
            if (row.deleted_at !== null) continue;
            writes.push(repo.softDelete(row.id));
          }
          await Promise.all(writes);
        },
        {
          now: () => this.clock.now(),
          changed: () => changesTo(clientConfigChannels(), ['client_config']),
        }
      );
      return { updated: true, numbers };
    } finally {
      bumpRequestReadVersion(this.db, 'access');
    }
  }
}
