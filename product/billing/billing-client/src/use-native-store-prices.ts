import { createSteadyEffect } from '@platform/clock-client/steady';
import type { StoreBillingPort } from '@platform/payments-shared/store-billing-port';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { type Accessor, createSignal } from 'solid-js';

type NativeStorePrices = {
  readonly prices: Accessor<Readonly<Record<string, string>> | undefined>;
  readonly loading: Accessor<boolean>;
  readonly error: Accessor<boolean>;
  readonly retry: () => void;
};

export function useNativeStorePrices(
  storeBilling: Pick<StoreBillingPort, 'loadProducts'> | undefined
): NativeStorePrices {
  const [prices, setPrices] = createSignal<
    Readonly<Record<string, string>> | undefined
  >(undefined);
  const [error, setError] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  createSteadyEffect(
    () => [storeBilling, attempt()] as const,
    ([billing]) => {
      setPrices(undefined);
      setError(false);
      if (billing === undefined) return;
      let active = true;
      void billing
        .loadProducts(SUBSCRIPTION_OFFER.switchablePriceKeys)
        .then((offers) => {
          if (!active) return;
          const map: Record<string, string> = {};
          for (const item of offers) {
            map[item.priceKey] = item.displayPrice;
          }
          setPrices(map);
          setError(false);
        })
        .catch(() => {
          if (!active) return;
          setPrices(undefined);
          setError(true);
        });
      return () => {
        active = false;
      };
    }
  );
  return {
    prices,
    loading: () =>
      storeBilling !== undefined && prices() === undefined && !error(),
    error,
    retry: () => setAttempt((count) => count + 1),
  };
}
