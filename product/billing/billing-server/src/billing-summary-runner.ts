import type { SubscriptionProviders } from '@platform/payments-shared/providers';
import type {
  SubscriptionBilling,
  SubscriptionChange,
} from '@platform/payments-shared/subscription';
import sql, { join } from '@platform/sql-shared/sql';
import type { ComposeCtx } from '@platform/sync-engine-results-shared/result-runner';
import { implementQuery } from '@platform/sync-engine-server/implement-query';
import { RetryableQueryError } from '@platform/sync-engine-shared/define-query';
import type { QueryRow } from '@platform/sync-engine-shared/v2';
import { billingCustomerLinkProvider } from '@product/auth-shared/external-account-providers';
import {
  OWN_EXTERNAL_ACCOUNTS_LIMIT,
  readCachedOwnExternalAccounts,
} from '@product/auth-shared/own-external-accounts-query';
import {
  type BillingSummaryValue,
  billingSummary,
} from '@product/billing-shared/billing-summary-query';
import { governingRow } from '@product/billing-shared/governing-row';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { queryRequires } from '@product/permissions-shared/query-permission';
import { readActiveAccountSubscriptions } from '@product/permissions-shared/read-access';
import {
  BILLING_LIVE_READ_MAX_AGE_MS,
  BILLING_LIVE_READ_MAX_STALE_MS,
  billingLiveReadKey,
} from './billing-reads';
import { nullableChangeSchema } from './subscription-change-schema';
import { isTrialEligible } from './trial-eligibility';

type StoredRow = {
  readonly provider: string | null;
  readonly status: string | null;
  readonly price_key: string | null;
  readonly currency: string | null;
  readonly unit_amount_minor: number | string | null;
  readonly price_version: string | null;
  readonly provider_price_id: string | null;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: number | boolean | null;
  readonly credit_cents: number | string | null;
  readonly disputed_at: string | null;
  readonly confirmed_at: string | Date | null;
};

type SummaryRow = NonNullable<BillingSummaryValue['subscription']>;

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function momentOrNull(value: unknown): string | Date | null {
  return typeof value === 'string' || value instanceof Date ? value : null;
}

function flagOrNull(value: unknown): number | boolean | null {
  return typeof value === 'number' || typeof value === 'boolean' ? value : null;
}

function amountOrNull(value: unknown): number | string | null {
  return typeof value === 'number' || typeof value === 'string' ? value : null;
}

function storedRowOf(row: QueryRow): StoredRow {
  const periodEnd = momentOrNull(row['current_period_end']);
  const disputedAt = momentOrNull(row['disputed_at']);
  return {
    provider: textOrNull(row['provider']),
    status: textOrNull(row['status']),
    price_key: textOrNull(row['price_key']),
    currency: textOrNull(row['currency']),
    unit_amount_minor: amountOrNull(row['unit_amount_minor']),
    price_version: textOrNull(row['price_version']),
    provider_price_id: textOrNull(row['provider_price_id']),
    current_period_end:
      periodEnd instanceof Date ? periodEnd.toISOString() : periodEnd,
    cancel_at_period_end: flagOrNull(row['cancel_at_period_end']),
    credit_cents: amountOrNull(row['credit_cents']),
    disputed_at:
      disputedAt instanceof Date ? disputedAt.toISOString() : disputedAt,
    confirmed_at: momentOrNull(row['confirmed_at']),
  };
}

const UNCONFIRMED = new Set<string | null>([null, 'incomplete', 'ended']);

function flag(value: number | boolean | null): boolean | null {
  return value === null ? null : value === true || value === 1;
}

function credit(value: number | string | null): number | null {
  if (value === null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function timestamp(value: string | Date | null): string | null {
  if (value === null) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function materializedRow(row: StoredRow): SummaryRow {
  return {
    provider: row.provider,
    status: row.status,
    price_key: row.price_key,
    currency: row.currency,
    current_period_end: row.current_period_end,
    cancel_at_period_end: flag(row.cancel_at_period_end),
    credit_cents: credit(row.credit_cents),
    disputed_at: row.disputed_at,
    confirmed_at: timestamp(row.confirmed_at),
  };
}

function providerRow(live: LiveSubscription): SummaryRow {
  const { change } = live;
  return {
    provider: change.provider,
    status: change.subscription.status,
    price_key: change.offerPriceKey,
    currency: change.currency ?? null,
    current_period_end:
      change.subscription.periodEndMs === null
        ? null
        : new Date(change.subscription.periodEndMs).toISOString(),
    cancel_at_period_end: change.subscription.endsAtPeriodEnd,
    credit_cents: change.creditCents ?? null,
    confirmed_at: new Date(live.asOfMs).toISOString(),
  };
}

type CustomerLink = {
  readonly provider: SubscriptionBilling;
  readonly customerId: string;
};

function compareProviderAndId(a: QueryRow, b: QueryRow): number {
  const pa = String(a['provider'] ?? '');
  const pb = String(b['provider'] ?? '');
  if (pa !== pb) return pa < pb ? -1 : 1;
  const ia = String(a['id'] ?? '');
  const ib = String(b['id'] ?? '');
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

async function readLinkedCustomerRows(
  ctx: ComposeCtx,
  names: readonly string[]
): Promise<readonly QueryRow[]> {
  const cached = readCachedOwnExternalAccounts(ctx.db, ctx.env.actorId);
  if (cached !== undefined) {
    const shared = await cached;
    if (shared.length <= OWN_EXTERNAL_ACCOUNTS_LIMIT) {
      const wanted = new Set(names);
      return shared
        .filter(
          (row) =>
            row['user_id'] === ctx.env.actorId &&
            typeof row['provider'] === 'string' &&
            wanted.has(row['provider'])
        )
        .sort(compareProviderAndId)
        .slice(0, 50);
    }
  }
  return ctx.db.query(sql<{
    provider: string;
    external_id: string | null;
  }>`
    SELECT provider, external_id FROM auth_external_accounts
    WHERE user_id = ${ctx.env.actorId} AND provider IN (${join(names)})
    ORDER BY provider, id
    LIMIT 50
  `);
}

async function linkedCustomers(
  ctx: ComposeCtx,
  providers: SubscriptionProviders | null
): Promise<readonly CustomerLink[]> {
  if (providers === null) return [];
  const configured = [...providers.byId.values()];
  const names = configured.map((p) => billingCustomerLinkProvider(p.provider));
  const rows = await readLinkedCustomerRows(ctx, names);
  return configured.flatMap((provider) => {
    const link = billingCustomerLinkProvider(provider.provider);
    const id = rows.find((row) => row['provider'] === link)?.['external_id'];
    return typeof id === 'string' && id.length > 0
      ? [{ provider, customerId: id }]
      : [];
  });
}

type LiveSubscription = {
  readonly change: SubscriptionChange;
  readonly asOfMs: number;
};

async function liveAtProviders(
  ctx: ComposeCtx,
  links: readonly CustomerLink[]
): Promise<LiveSubscription | null> {
  for (const { provider, customerId } of links) {
    const read = await ctx.external.read(
      {
        key: billingLiveReadKey(provider.provider, ctx.env.actorId),
        result: nullableChangeSchema,
        maxAgeMs: BILLING_LIVE_READ_MAX_AGE_MS,
        maxStaleMs: BILLING_LIVE_READ_MAX_STALE_MS,
      },
      () => provider.readLiveSubscription(customerId)
    );
    const change = read.value;
    if (
      change !== null &&
      change.provider === provider.provider &&
      change.customerId === customerId
    )
      return { change, asOfMs: read.asOfMs };
  }
  return null;
}

export function billingSummaryRunner(
  providers: () => SubscriptionProviders | null
) {
  return implementQuery(billingSummary, {
    authorize: queryRequires(PERMISSION.billingManage),
    async compose(ctx): Promise<BillingSummaryValue> {
      const [found, links] = await Promise.all([
        readActiveAccountSubscriptions(ctx.db, ctx.env.actorId),
        linkedCustomers(ctx, providers()),
      ]);
      const rows = found.map(storedRowOf);
      const governing = governingRow(rows);
      const neverReachedCheckout = found.length === 0 && links.length === 0;
      const materialized: BillingSummaryValue = {
        subscription: governing === null ? null : materializedRow(governing),
        confirmedBy: 'materialized',
        trialEligible:
          neverReachedCheckout ||
          (await isTrialEligible(ctx.db, ctx.env.actorId, found)),
      };
      if (!UNCONFIRMED.has(governing?.status ?? null)) return materialized;
      try {
        const live = await liveAtProviders(ctx, links);
        return live === null
          ? materialized
          : {
              subscription: providerRow(live),
              confirmedBy: 'provider',
              trialEligible: false,
            };
      } catch (error) {
        if (error instanceof RetryableQueryError) return materialized;
        throw error;
      }
    },
  });
}
