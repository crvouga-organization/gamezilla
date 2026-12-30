// @io-wall-ok locale

import { Handles } from '@product/test-ids-shared/handles';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { accountIdOf } from '@product/test-world-harness/identity';
import {
  nodeAttribute,
  nodeText,
  shownText,
  visible,
} from '@product/test-world-harness/observations';

import {
  providerPeriodEndMs,
  providerTrialEndMs,
} from './billing-provider-driver';

const DAY_MS = 24 * 60 * 60 * 1000;

export type OfferPriceShown = {
  readonly amount: string;
  readonly per: 'month' | 'year' | null;
  readonly perMonth: string | null;
  readonly savingPercent: number | null;
  readonly current: boolean;
};

function perOf(terms: string | null): OfferPriceShown['per'] {
  if (terms?.startsWith('per month') === true) return 'month';
  if (terms?.startsWith('per year') === true) return 'year';
  return null;
}

export async function offerPriceShown(
  s: ProductHarness,
  actorId: string,
  priceKey: string
): Promise<OfferPriceShown | null> {
  const tile = Handles.billingPrice(priceKey);
  const amount = await nodeText(s, actorId, [tile, Handles.billingPriceAmount]);
  if (amount === null) return null;
  const terms = await nodeText(s, actorId, [tile, Handles.billingPriceTerms]);
  const saving = (await visible(s, actorId, [tile, Handles.billingPriceSaving]))
    ? await nodeText(s, actorId, [tile, Handles.billingPriceSaving])
    : null;
  const percent = saving === null ? null : /(\d+)%/.exec(saving)?.[1];
  return {
    amount: amount.trim(),
    per: perOf(terms?.trim() ?? null),
    perMonth: /·\s*(\S+)\/month/.exec(terms ?? '')?.[1] ?? null,
    savingPercent:
      percent === undefined || percent === null ? null : Number(percent),
    current:
      (await nodeAttribute(s, actorId, [tile], 'aria-current')) === 'true',
  };
}

export async function freeTrialOffered(
  s: ProductHarness,
  actorId: string
): Promise<number | null> {
  if (!(await visible(s, actorId, [Handles.billingSubscribe]))) return null;
  const label = await nodeText(s, actorId, [Handles.billingSubscribe]);
  const days = /(\d+)-day free trial/.exec(label ?? '')?.[1];
  return days === undefined ? null : Number(days);
}

export async function freeTrialPromised(
  s: ProductHarness,
  actorId: string
): Promise<boolean | null> {
  const offerText = await shownText(s, actorId, [Handles.billingScreen]);
  return offerText === null ? null : /free trial/i.test(offerText);
}

type SubscribePrice = {
  readonly amount: string;
  readonly per: OfferPriceShown['per'];
  readonly from: 'first day' | 'end of the free trial';
};

export async function subscribePriceShown(
  s: ProductHarness,
  actorId: string
): Promise<SubscribePrice | null> {
  const terms = await shownText(s, actorId, [Handles.billingSubscribeTerms]);
  const match = /^(Then )?(\S+) (per (?:month|year))\./.exec(terms ?? '');
  if (match === null) return null;
  return {
    amount: match[2] ?? '',
    per: perOf(match[3] ?? null),
    from: match[1] === undefined ? 'first day' : 'end of the free trial',
  };
}

function dayOf(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

type FreeTrialShown = {
  readonly endsOn: string | null;
  readonly daysLeft: number;
};

export async function freeTrialShown(
  s: ProductHarness,
  actorId: string
): Promise<FreeTrialShown | null> {
  const status = await nodeText(s, actorId, [Handles.billingStatus]);
  const match = /Free trial · ends (.+) \((\d+) days? left\)/.exec(
    status ?? ''
  );
  if (match === null) return null;
  const endsMs = Date.parse(match[1] ?? '');
  return {
    endsOn: Number.isFinite(endsMs) ? dayOf(endsMs) : null,
    daysLeft: Number(match[2]),
  };
}

export async function freeTrialEndDay(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const accountId = await accountIdOf(s, actorId);
  if (accountId === null) return null;
  const endMs = await providerTrialEndMs(s, accountId);
  return endMs === null ? null : dayOf(endMs);
}

export async function entitlementLastDayShown(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const status = await nodeText(s, actorId, [Handles.billingStatus]);
  const shown = /Subscription entitlement until (.+)$/.exec(
    status?.trim() ?? ''
  )?.[1];
  if (shown === undefined) return null;
  const ms = Date.parse(shown);
  return Number.isFinite(ms) ? dayOf(ms) : null;
}

export async function dayAfterPeriodEnd(
  s: ProductHarness,
  actorId: string,
  days: number
): Promise<string | null> {
  const accountId = await accountIdOf(s, actorId);
  if (accountId === null) return null;
  return dayOf((await providerPeriodEndMs(s, accountId)) + days * DAY_MS);
}

export async function offeredNewCard(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  if (!(await visible(s, actorId, [Handles.billingManage]))) return false;
  const label = await nodeText(s, actorId, [Handles.billingManage]);
  return label?.includes('Update payment method') === true;
}
