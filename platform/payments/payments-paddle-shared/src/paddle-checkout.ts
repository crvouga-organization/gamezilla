import { isPaddlePrice, isPaddleTransaction } from './paddle-guards';
import { isRecord } from './value-guards';
import {
  PADDLE_CUSTOM_DATA,
  type PaddlePrice,
  type PaddleTransaction,
} from './wire';

export type PaddleCheckout = PaddleTransaction & {
  readonly items: readonly [
    { readonly quantity: 1; readonly price: PaddlePrice },
  ];
  readonly checkout: { readonly url: string | null } | null;
};

function isCheckoutItemList(items: unknown): items is PaddleCheckout['items'] {
  if (!Array.isArray(items) || items.length !== 1) return false;
  const item: unknown = items[0];
  if (
    !isRecord(item) ||
    item['quantity'] !== 1 ||
    !isPaddlePrice(item['price'])
  )
    return false;
  const catalogId =
    item['price'].custom_data?.[PADDLE_CUSTOM_DATA.catalogPriceId];
  return typeof catalogId === 'string' && catalogId.trim().length > 0;
}

export function isPaddleCheckout(value: unknown): value is PaddleCheckout {
  if (
    !isPaddleTransaction(value) ||
    !('items' in value) ||
    !('checkout' in value)
  )
    return false;
  if (!isCheckoutItemList(value.items)) return false;
  const { checkout } = value;
  return (
    checkout === null ||
    (isRecord(checkout) &&
      (checkout['url'] === null || typeof checkout['url'] === 'string'))
  );
}

export function checkoutItemFor(
  price: PaddlePrice,
  trialEligible: boolean | undefined
): Record<string, unknown> {
  if (trialEligible !== false || price.trial_period === null) {
    return { price_id: price.id, quantity: 1 };
  }
  return {
    quantity: 1,
    price: {
      product_id: price.product_id,
      description: price.description,
      ...(price.name === null ? {} : { name: price.name }),
      unit_price: price.unit_price,
      billing_cycle: price.billing_cycle,
      unit_price_overrides: price.unit_price_overrides,
      trial_period: null,
      ...(price.custom_data === null ? {} : { custom_data: price.custom_data }),
    },
  };
}

export type PaddlePick = {
  readonly catalogPriceId: string;
  readonly trialEligible: boolean | undefined;
};

export function chargesFor(row: PaddleCheckout, pick: PaddlePick): boolean {
  const { price } = row.items[0];
  return (
    price.custom_data?.[PADDLE_CUSTOM_DATA.catalogPriceId] ===
      pick.catalogPriceId &&
    (pick.trialEligible !== false || price.trial_period === null)
  );
}

export function checkReady(row: PaddleTransaction, customerId: string) {
  if (
    row.customer_id !== customerId ||
    row.status !== 'ready' ||
    !row.id.trim()
  )
    throw new Error('paddle: unexpected checkout transaction');
}
