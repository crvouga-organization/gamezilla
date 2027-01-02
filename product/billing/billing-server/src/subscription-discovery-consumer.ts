import type { OutboxConsumerRegistry } from '@platform/outbox-shared/define-consumer';
import { readOverdueOutboxWork } from '@platform/outbox-shared/overdue';
import { defineRecurringOutboxConsumer } from '@platform/outbox-shared/recurring';
import type {
  OutboxConsumerCtx,
  OutboxConsumerResult,
  OutboxPrepareCtx,
} from '@platform/outbox-shared/types';
import {
  isTestSubscriptionProvider,
  type SubscriptionProviders,
} from '@platform/payments-shared/providers';
import type {
  Subscription,
  SubscriptionBilling,
  SubscriptionListing,
} from '@platform/payments-shared/subscription';
import { isTransientConflict } from '@platform/sql-client-shared/transient-conflict';
import sql from '@platform/sql-shared/sql';
import { SUBSCRIPTION_DELIVERY } from '@product/billing-shared/durable-billing-ids';
import {
  CLOSED_CUSTOMERS_CHECKED_PER_RUN,
  SUBSCRIPTION_DISCOVERY_EVERY_MS,
  SUBSCRIPTION_DISCOVERY_PAGE_SIZE,
  SUBSCRIPTION_DISCOVERY_PAGES_PER_RUN,
  SUBSCRIPTION_FULL_SCAN_INTERVAL_MS,
  subscriptionDiscoveryBackoffMs,
  subscriptionDiscoveryDue,
} from '@product/billing-shared/subscription-discovery';
import type { SubscriptionRow } from '@product/billing-shared/subscription-row';
import { readBillingGracePeriodMs } from '@product/permissions-shared/read-access';
import { type Transact, transactWith, transactWithin } from './billing-changes';
import { CHECKOUT_SETTLEMENT_CONSUMER } from './checkout-settlement-consumer';
import { settleClosedCustomerPayments } from './closed-customer-payments';
import type { SubscriptionReconciliation } from './reconcile-subscription-change';
import {
  reconciledAccounts,
  reconcileSubscriptionChange,
} from './reconcile-subscription-change';
import {
  countWebhookTimeliness,
  recordReconciliationRound,
} from './reconciliation-metrics';
import type { DiscoveryProgress } from './reconciliation-progress';
import {
  ReconciliationProgressRepository,
  readReconciliationProgress,
} from './reconciliation-progress';
import { SUBSCRIPTION_RECHECK_CONSUMER } from './subscription-recheck-consumer';

const SUBSCRIPTION_DISCOVERY_CONSUMER = SUBSCRIPTION_DELIVERY.discover;

const RECONCILIATION_OBLIGATION_CONSUMERS: readonly string[] = [
  CHECKOUT_SETTLEMENT_CONSUMER,
  SUBSCRIPTION_RECHECK_CONSUMER,
];

type Discovery = {
  readonly accountIds: readonly string[];
  readonly missed: number;
  readonly unavailable: boolean;
};

type DiscoveryTally = { accountIds: string[]; missed: number };

export type DiscoveryLimits = {
  readonly pageSize: number;
  readonly pagesPerRun: number;
  readonly closedCustomersPerRun: number;
};

export const DISCOVERY_LIMITS: DiscoveryLimits = {
  pageSize: SUBSCRIPTION_DISCOVERY_PAGE_SIZE,
  pagesPerRun: SUBSCRIPTION_DISCOVERY_PAGES_PER_RUN,
  closedCustomersPerRun: CLOSED_CUSTOMERS_CHECKED_PER_RUN,
};

function sameSubscription(
  row: Pick<
    SubscriptionRow,
    'status' | 'current_period_end' | 'cancel_at_period_end'
  >,
  subscription: Subscription
): boolean {
  const periodEndMs =
    row.current_period_end === null
      ? null
      : new Date(row.current_period_end).getTime();
  return (
    row.status === subscription.status &&
    periodEndMs === subscription.periodEndMs &&
    Boolean(Number(row.cancel_at_period_end)) === subscription.endsAtPeriodEnd
  );
}

async function settledLocally(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  listing: SubscriptionListing
): Promise<boolean> {
  const rows = await ctx.tx.query(sql<{
    status: string | null;
    current_period_end: string | null;
    cancel_at_period_end: number | boolean | null;
    deleted_at: string | Date | null;
  }>`
    SELECT status, current_period_end, cancel_at_period_end, deleted_at
      FROM billing_subscriptions
     WHERE id = ${`${provider.provider}:${listing.subscriptionId}`}
  `);
  const row = rows[0];
  if (
    row !== undefined &&
    (row.deleted_at !== null || sameSubscription(row, listing.subscription))
  )
    return true;
  return await closedWithAccount(ctx, provider, listing);
}

async function closedWithAccount(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  listing: SubscriptionListing
): Promise<boolean> {
  const closures = await ctx.tx.query(sql<{ id: string }>`
    SELECT id FROM billing_account_closures
     WHERE provider = ${provider.provider}
       AND subscription_id = ${listing.subscriptionId}
  `);
  return closures.length > 0;
}

async function reconcileListing(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  listing: SubscriptionListing,
  transact: Transact
): Promise<SubscriptionReconciliation | null> {
  if (await settledLocally(ctx, provider, listing)) return null;
  const readAtMs = ctx.clock.now();
  const change = await provider.readSubscription(listing.subscriptionId);
  if (change === null || change.provider !== provider.provider) return null;
  return await reconcileSubscriptionChange({
    transact,
    clock: ctx.clock,
    createId: ctx.createId,
    provider,
    change,
    readAtMs,
    read: () => Promise.resolve(change),
    accountHint: listing.accountId,
  });
}

async function discoverPage(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  scan: {
    readonly cursor: string | null;
    readonly limit: number;
    readonly endedSinceMs: number;
    readonly tally: DiscoveryTally;
    readonly transact: Transact;
  }
): Promise<string | null> {
  const page = await provider.listSubscriptions({
    cursor: scan.cursor,
    limit: scan.limit,
    endedSinceMs: scan.endedSinceMs,
    customerId: null,
  });
  for (const listing of page.subscriptions) {
    const reconciled = await reconcileListing(
      ctx,
      provider,
      listing,
      scan.transact
    );
    if (reconciled === null) continue;
    if (reconciled.kind === 'projected' && reconciled.applied)
      scan.tally.missed += 1;
    scan.tally.accountIds.push(...reconciledAccounts(reconciled));
  }
  return page.cursor;
}

function discoveryDue(progress: DiscoveryProgress, nowMs: number): boolean {
  if (progress.retryAtMs !== null && progress.retryAtMs > nowMs) return false;
  if (progress.cursor !== null || progress.lastFullScanAtMs === null)
    return true;
  return (
    progress.lastFullScanAtMs + SUBSCRIPTION_FULL_SCAN_INTERVAL_MS <= nowMs
  );
}

async function scanPages(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  scan: {
    readonly claimed: DiscoveryProgress;
    readonly limits: DiscoveryLimits;
    readonly transact: Transact;
  }
): Promise<Discovery & { readonly progress: DiscoveryProgress }> {
  const nowMs = ctx.clock.now();
  const { claimed, limits } = scan;
  let progress: DiscoveryProgress = {
    ...claimed,
    scanStartedAtMs:
      claimed.cursor === null ? nowMs : (claimed.scanStartedAtMs ?? nowMs),
  };
  const tally: DiscoveryTally = { accountIds: [], missed: 0 };
  const endedSinceMs = nowMs - (await readBillingGracePeriodMs(ctx.tx));
  for (let page = 0; page < limits.pagesPerRun; page += 1) {
    let cursor: string | null;
    try {
      cursor = await discoverPage(ctx, provider, {
        cursor: progress.cursor,
        limit: limits.pageSize,
        endedSinceMs,
        tally,
        transact: scan.transact,
      });
    } catch (error) {
      if (isTransientConflict(error)) throw error;
      const failures = progress.failures + 1;
      progress = {
        ...progress,
        failures,
        retryAtMs: nowMs + subscriptionDiscoveryBackoffMs(failures),
        unavailableSinceMs: progress.unavailableSinceMs ?? nowMs,
      };
      return { ...tally, unavailable: true, progress };
    }
    progress = {
      ...progress,
      cursor,
      failures: 0,
      retryAtMs: null,
      unavailableSinceMs: null,
      ...(cursor === null ? { lastFullScanAtMs: nowMs } : {}),
    };
    if (cursor === null) break;
  }
  return { ...tally, unavailable: false, progress };
}

async function discoverSubscriptions(
  ctx: OutboxConsumerCtx,
  provider: SubscriptionBilling,
  limits: DiscoveryLimits = DISCOVERY_LIMITS,
  transact: Transact = transactWithin(ctx.tx)
): Promise<Discovery> {
  const nowMs = ctx.clock.now();
  const progress = new ReconciliationProgressRepository(ctx.tx);
  const claimed = await progress.claim(provider.provider, nowMs);
  if (claimed === null || !discoveryDue(claimed, nowMs))
    return {
      accountIds: [],
      missed: 0,
      unavailable:
        claimed !== null &&
        claimed.retryAtMs !== null &&
        claimed.retryAtMs > nowMs,
    };
  const scanned = await scanPages(ctx, provider, { claimed, limits, transact });
  await progress.save(scanned.progress, nowMs);
  return scanned;
}

async function reportReconciliationRound(
  db: Parameters<typeof readOverdueOutboxWork>[0],
  nowMs: number,
  outcome: 'success' | 'provider_unavailable'
): Promise<void> {
  const overdue = await readOverdueOutboxWork(db, {
    consumerIds: RECONCILIATION_OBLIGATION_CONSUMERS,
    nowMs,
  });
  const scans = await readReconciliationProgress(db);
  const sinceEach = (read: (scan: DiscoveryProgress) => number | null) =>
    Math.max(
      0,
      ...scans.map((scan) => {
        const at = read(scan);
        return at === null ? 0 : nowMs - at;
      })
    );
  recordReconciliationRound({
    outcome,
    backlog: overdue.count,
    oldestUnreconciledAgeMs:
      overdue.oldestDueAtMs === null ? 0 : nowMs - overdue.oldestDueAtMs,
    lastFullScanAgeMs: sinceEach(
      (scan) => scan.lastFullScanAtMs ?? scan.createdAtMs
    ),
    providerUnavailableMs: sinceEach((scan) => scan.unavailableSinceMs),
  });
}

const UNREPORTED = Number.NaN;

type PreparedDiscovery =
  | {
      readonly ok: true;
      readonly accountIds: readonly string[];
      readonly unavailable: boolean;
    }
  | { readonly ok: false; readonly error: unknown };

function reportFailedRound(): void {
  recordReconciliationRound({
    outcome: 'failure',
    backlog: UNREPORTED,
    oldestUnreconciledAgeMs: UNREPORTED,
    lastFullScanAgeMs: UNREPORTED,
    providerUnavailableMs: UNREPORTED,
  });
}

async function discoverOutsideTx(
  ctx: OutboxPrepareCtx,
  providers: SubscriptionProviders | null,
  limits: DiscoveryLimits
): Promise<PreparedDiscovery> {
  try {
    const accountIds = new Set<string>();
    let unavailable = false;
    const stepCtx = {
      tx: ctx.db,
      clock: ctx.clock,
      createId: ctx.createId,
    };
    const transact = transactWith(ctx.db, () => ctx.clock.now());
    for (const provider of providers?.byId.values() ?? []) {
      if (
        providers !== null &&
        isTestSubscriptionProvider(providers, provider.provider)
      ) {
        continue;
      }
      const found = await discoverSubscriptions(
        stepCtx,
        provider,
        limits,
        transact
      );
      if (!found.unavailable)
        await settleClosedCustomerPayments(ctx.db, {
          provider,
          nowMs: ctx.clock.now(),
          limit: limits.closedCustomersPerRun,
        });
      for (const id of found.accountIds) accountIds.add(id);
      for (let n = 0; n < found.missed; n += 1)
        countWebhookTimeliness('missed');
      unavailable ||= found.unavailable;
    }
    return { ok: true, accountIds: [...accountIds].sort(), unavailable };
  } catch (error) {
    return { ok: false, error };
  }
}

export function registerSubscriptionDiscovery(
  registry: OutboxConsumerRegistry,
  providers: SubscriptionProviders | null,
  limits: DiscoveryLimits = DISCOVERY_LIMITS
): void {
  registry.register(
    defineRecurringOutboxConsumer({
      id: SUBSCRIPTION_DISCOVERY_CONSUMER,
      on: subscriptionDiscoveryDue,
      everyMs: SUBSCRIPTION_DISCOVERY_EVERY_MS,
      prepare: (ctx) => discoverOutsideTx(ctx, providers, limits),
      handler: async (
        ctx,
        _payload,
        prepared
      ): Promise<OutboxConsumerResult> => {
        if (!prepared.ok) {
          reportFailedRound();
          throw prepared.error;
        }
        const outcome = prepared.unavailable
          ? 'provider_unavailable'
          : 'success';
        return {
          notifyUserIds: prepared.accountIds,
          afterCommit: async (db) => {
            try {
              await reportReconciliationRound(db, ctx.clock.now(), outcome);
            } catch (error) {
              reportFailedRound();
              throw error;
            }
          },
        };
      },
    })
  );
}
