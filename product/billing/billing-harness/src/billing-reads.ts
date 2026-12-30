import sql from '@platform/sql-shared/sql';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  nodeAttribute,
  nodeText,
  visible,
} from '@product/test-world-harness/observations';

type SubscriptionRowRaw = {
  readonly status: string;
  readonly price_key: string | null;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: number | boolean | null;
};

export type SubscriptionRowView = {
  readonly status: string;
  readonly price_key: string | null;
  readonly current_period_end: string | null;
  readonly cancel_at_period_end: number;
};

function normalizeRow(
  row: SubscriptionRowRaw | undefined
): SubscriptionRowView | null {
  if (row === undefined) return null;
  return {
    status: row.status,
    price_key: row.price_key,
    current_period_end: row.current_period_end,
    cancel_at_period_end:
      row.cancel_at_period_end === true || row.cancel_at_period_end === 1
        ? 1
        : 0,
  };
}

export async function subscriptionEntitlement(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return (
    (await nodeAttribute(
      s,
      actorId,
      [Handles.subscriptionEntitlement],
      'data-entitlement'
    )) ?? (await nodeText(s, actorId, [Handles.subscriptionEntitlement]))
  );
}

async function creditCentsShown(
  s: ProductHarness,
  actorId: string
): Promise<number> {
  const raw = await nodeAttribute(
    s,
    actorId,
    [Handles.billingCredit],
    'data-credit-cents'
  );
  if (raw === null) return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export type SubscriptionShown = {
  readonly state: string;
  readonly periodEndMs: number | null;
  readonly accessEndMs: number | null;
  readonly creditCents: number;
};

export async function subscriptionShown(
  s: ProductHarness,
  actorId: string
): Promise<SubscriptionShown | null> {
  const state = await nodeAttribute(
    s,
    actorId,
    [Handles.billingStatus],
    'data-state'
  );
  if (state === null) return null;
  const [end, accessEnd, creditCents] = await Promise.all([
    nodeAttribute(s, actorId, [Handles.billingStatus], 'data-period-end'),
    nodeAttribute(s, actorId, [Handles.billingStatus], 'data-entitlement-end'),
    creditCentsShown(s, actorId),
  ]);
  return {
    state,
    periodEndMs: end === null ? null : Date.parse(end),
    accessEndMs: accessEnd === null ? null : Date.parse(accessEnd),
    creditCents,
  };
}

export async function currentPriceKey(
  s: ProductHarness,
  actorId: string,
  priceKeys: readonly string[]
): Promise<string | null> {
  for (const key of priceKeys) {
    const current = await nodeAttribute(
      s,
      actorId,
      [Handles.billingPrice(key)],
      'aria-current'
    );
    if (current === 'true') return key;
  }
  return null;
}

export async function billingNotice(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return await nodeAttribute(
    s,
    actorId,
    [Handles.billingNotice],
    'data-notice'
  );
}

export async function billingButtonVisible(
  s: ProductHarness,
  actorId: string,
  which: 'subscribe' | 'manage' | 'unlock' | 'checkAgain'
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const handle = {
    subscribe: Handles.billingSubscribe,
    manage: Handles.billingManage,
    unlock: Handles.billingUnlock,
    checkAgain: Handles.billingCheckAgain,
  }[which];
  return await ui.get(handle).isVisible();
}

export async function billingButtonEnabled(
  s: ProductHarness,
  actorId: string,
  which: 'subscribe' | 'manage'
): Promise<boolean> {
  const handle = {
    subscribe: Handles.billingSubscribe,
    manage: Handles.billingManage,
  }[which];
  if (!(await visible(s, actorId, [handle]))) return false;
  const [disabled, ariaDisabled] = await Promise.all([
    nodeAttribute(s, actorId, [handle], 'disabled'),
    nodeAttribute(s, actorId, [handle], 'aria-disabled'),
  ]);
  return disabled === null && ariaDisabled !== 'true';
}

export async function subscribeRefusalShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return (await nodeAttribute(s, actorId, ['toast'], 'data-tone')) === 'error';
}

export async function serverSubscriptionRow(
  s: ProductHarness,
  accountId: string
): Promise<SubscriptionRowView | null> {
  const rows =
    await s.harness.serverSql.sqlClient.query(sql<SubscriptionRowRaw>`
    SELECT status, price_key, current_period_end, cancel_at_period_end
    FROM billing_subscriptions
    WHERE account_id = ${accountId} AND deleted_at IS NULL
    ORDER BY updated_at DESC, id ASC
    LIMIT 1`);
  return normalizeRow(rows[0]);
}

export async function providerPageShown(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const actor = s.actors.get(actorId);
  const address =
    actor !== undefined
      ? await actor.externalPage.currentUrl()
      : s.harness.browser(actorId).address();
  if (address === null) return null;
  return s.harness.billing?.at(address)?.id ?? null;
}

export function checkoutProvider(s: ProductHarness): string {
  const providers = s.harness.billing;
  if (providers === null) throw new Error('billing: no payment provider');
  return providers.checkout().id;
}
