import { createTimedValue, useClock } from '@platform/clock-client/solid';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import {
  CHECKOUT_RETURN_PARAM,
  isPaidCheckoutReturn,
} from '@platform/payments-shared/checkout-return';
import type { StoreBillingPort } from '@platform/payments-shared/store-billing-port';
import type { Decision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  useLocalSearchParams,
  useOpenExternalUrl,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useCurrentUser } from '@product/auth-client/use-current-user';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { useOfferBenefits } from '@product/permissions-client/access-content';
import { useUnlock } from '@product/permissions-client/unlock';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createEffect, createMemo, untrack } from 'solid-js';
import { BillingScreenView } from './billing-screen-view';
import type { BillingView, BillingViewInput } from './billing-view-model';
import { billingViewChangesAtMs, buildBillingView } from './billing-view-model';
import { CancellationFeedbackSection } from './cancellation-feedback-section';
import { type CheckoutReturn, useCheckoutReturn } from './checkout-return';
import { confirmCheckoutReturn } from './confirm-checkout-return';
import { manageSubscription } from './manage-subscription';
import { useOfferWelcome } from './offer-welcome';
import { OfferWelcomeModal } from './offer-welcome-modal';
import { offerWelcomeDue } from './offer-welcome-state';
import { openCheckout } from './open-checkout';
import type { SubscribeOptions } from './subscription-actions';
import {
  useConfirmCheckout,
  useManageSubscription,
  useSubscribe,
} from './use-billing-operations';
import { useMySubscriptionRow } from './use-billing-summary';
import { useNativeStorePrices } from './use-native-store-prices';
import { useProviderSubscriptionCheck } from './use-provider-subscription-check';

function useBillingView(
  subscribe: Accessor<Decision>,
  checkoutReturn: CheckoutReturn
): Accessor<BillingView> {
  const subscription = useMySubscriptionRow();
  const currentUser = useCurrentUser();
  const { config } = useClientConfig();
  const engine = useSyncEngine();
  const unlock = useUnlock();
  const env = useOptionalClientEnv();
  const storeBilling = env?.storeBilling;
  const billingAvailable =
    storeBilling !== undefined || env?.hostedBillingAvailable !== false;
  const canView = useCan(PERMISSION.billingView);
  const canManage = useCan(PERMISSION.billingManage);
  const input = createTimedValue(
    (nowMs): BillingViewInput => ({
      canView: canView(),
      canSubscribe: billingAvailable && subscribe().allowed,
      canManage: billingAvailable && canManage(),
      subscribeUnlockLabel:
        billingAvailable && subscribe().reason === 'requires_account'
          ? (unlock.label(subscribe()) ?? null)
          : null,
      hasCustomer:
        currentUser.billingCustomerId !== null ||
        (storeBilling !== undefined && subscription.row() !== null),
      row: subscription.row(),
      trialEligible: subscription.trialEligible(),
      nowMs,
      graceMs: config().billing_grace_period_ms,
      confirmedAtMs: engine.status().lastSyncedAtMs,
      online: engine.status().online,
      loading:
        subscription.loading() ||
        currentUser.isLoading ||
        !checkoutReturn.ready(),
      checkoutReturnedAtMs: checkoutReturn.returnedAtMs(),
    }),
    billingViewChangesAtMs
  );
  return createMemo(() => {
    const view = buildBillingView(input());
    return billingAvailable ? view : { ...view, showPricing: false };
  });
}

function useCheckoutReturnTracking(): CheckoutReturn {
  const checkoutReturn = useCheckoutReturn();
  const params = useLocalSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const clock = useClock();
  const confirm = useConfirmCheckout();
  const engine = useSyncEngine();
  createEffect(
    () => isPaidCheckoutReturn(params()[CHECKOUT_RETURN_PARAM]),
    (paidReturn) => {
      if (!paidReturn) return;
      const query = untrack(params);
      if (untrack(checkoutReturn.returnedAtMs) === null) {
        checkoutReturn.mark(clock.now());
      }
      router.replace(untrack(pathname));
      void confirmCheckoutReturn({
        params: query,
        confirm,
        refresh: () => void engine.refreshQueries('changed'),
      });
    }
  );
  return checkoutReturn;
}

function useClearShownCheckoutReturn(
  view: Accessor<BillingView>,
  checkoutReturn: CheckoutReturn
): void {
  createEffect(
    () => {
      const state = view().state;
      if (checkoutReturn.returnedAtMs() === null) return false;
      return !(state === 'loading' || state === 'none' || state === 'ended');
    },
    (subscriptionShown) => {
      if (subscriptionShown) checkoutReturn.clear();
    }
  );
}

function dateFormatterFor(readLocale: () => string): (ms: number) => string {
  return (ms) =>
    dateTimeFormat(readLocale(), {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ms));
}

type CheckoutActions = {
  readonly startCheckout: (
    allowDeparture: () => void,
    options?: SubscribeOptions
  ) => Promise<void>;
  readonly manage: (allowDeparture: () => void) => Promise<void>;
  readonly checkAgain: () => void;
  readonly restore?: () => Promise<void>;
};

async function verifyStorePurchase(args: {
  readonly storeBilling: StoreBillingPort;
  readonly confirm: (sessionId: string, provider?: string) => Promise<boolean>;
  readonly refresh: () => void;
  readonly accountId: string;
  readonly priceKey: string;
}): Promise<void> {
  const proof = await args.storeBilling.purchase({
    priceKey: args.priceKey,
    accountId: args.accountId,
  });
  if (proof === null) return;
  const confirmed = await args.confirm(proof.token, args.storeBilling.provider);
  if (confirmed) await args.storeBilling.finishTransaction(proof);
  args.refresh();
}

async function restoreStorePurchases(args: {
  readonly storeBilling: StoreBillingPort;
  readonly confirm: (sessionId: string, provider?: string) => Promise<boolean>;
  readonly refresh: () => void;
}): Promise<void> {
  const purchases = await args.storeBilling.restore();
  for (const proof of purchases) {
    const confirmed = await args.confirm(
      proof.token,
      args.storeBilling.provider
    );
    if (confirmed) await args.storeBilling.finishTransaction(proof);
  }
  args.refresh();
}

function runSubscribeAction(args: {
  readonly storeBilling: StoreBillingPort | undefined;
  readonly accountId: string;
  readonly signInRequiredMessage: string;
  readonly origin: () => string;
  readonly confirm: (sessionId: string, provider?: string) => Promise<boolean>;
  readonly subscribe: (input: {
    readonly returnUrl: string;
    readonly priceKey?: string | undefined;
    readonly currency?: string | undefined;
  }) => Promise<string>;
  readonly openExternalUrl: (url: string) => Promise<void>;
  readonly refresh: () => void;
  readonly allowDeparture: () => void;
  readonly options?: SubscribeOptions | undefined;
}): Promise<void> {
  const priceKey = args.options?.priceKey ?? SUBSCRIPTION_OFFER.defaultPriceKey;
  if (args.storeBilling !== undefined) {
    if (args.accountId.length === 0) {
      return Promise.reject(new Error(args.signInRequiredMessage));
    }
    return verifyStorePurchase({
      storeBilling: args.storeBilling,
      confirm: args.confirm,
      refresh: args.refresh,
      accountId: args.accountId,
      priceKey,
    });
  }
  const currency = args.options?.currency;
  return openCheckout({
    start: () =>
      args.subscribe({
        returnUrl: `${args.origin()}${SUBSCRIPTION_OFFER.portal.defaultReturnUrlPath}`,
        priceKey,
        ...(currency !== undefined ? { currency } : {}),
      }),
    open: (url) => {
      args.allowDeparture();
      return args.openExternalUrl(url);
    },
    refresh: args.refresh,
  });
}

function useCheckoutActions(
  checkoutReturn: CheckoutReturn,
  checkWithProvider: ReturnType<typeof useProviderSubscriptionCheck>
): CheckoutActions {
  const { t } = useLingui();
  const env = useOptionalClientEnv();
  const storeBilling = env?.storeBilling;
  const currentUser = useCurrentUser();
  const subscribe = useSubscribe();
  const confirm = useConfirmCheckout();
  const hostedManage = useManageSubscription();
  const openExternalUrl = useOpenExternalUrl();
  const engine = useSyncEngine();
  const clock = useClock();
  const subscription = useMySubscriptionRow();
  const refresh = (): void => void engine.refreshQueries();
  const startCheckout = (
    allowDeparture: () => void,
    options?: SubscribeOptions
  ): Promise<void> =>
    runSubscribeAction({
      storeBilling,
      accountId: currentUser.id,
      signInRequiredMessage: t`Sign in to subscribe`,
      origin: () => env?.origin() ?? '',
      confirm,
      subscribe,
      openExternalUrl,
      refresh,
      allowDeparture,
      options,
    });
  const manage = (allowDeparture: () => void): Promise<void> =>
    manageSubscription({
      storeBilling,
      hostedBillingAvailable: env?.hostedBillingAvailable !== false,
      subscriptionProvider: subscription.row()?.provider ?? null,
      openPortal: () => hostedManage(allowDeparture),
    });
  const checkAgain = (): void => {
    if (!engine.status().online) return;
    checkoutReturn.mark(clock.now());
    refresh();
    void checkWithProvider();
  };
  return {
    startCheckout,
    manage,
    checkAgain,
    ...(storeBilling !== undefined
      ? {
          restore: () =>
            restoreStorePurchases({ storeBilling, confirm, refresh }),
        }
      : {}),
  };
}

function useBillingRefresh(
  view: Accessor<BillingView>,
  checkWithProvider: ReturnType<typeof useProviderSubscriptionCheck>
): () => Promise<void> {
  const engine = useSyncEngine();
  return async () => {
    const current = view();
    const shouldCheckProvider =
      current.online &&
      (current.askProvider ||
        current.entitlement === 'active' ||
        current.manage);
    await Promise.all([
      engine.refreshQueries(),
      shouldCheckProvider
        ? checkWithProvider().catch(() => undefined)
        : undefined,
    ]);
  };
}

export function BillingScreen(): JSX.Element {
  const env = useOptionalClientEnv();
  const storePrices = useNativeStorePrices(env?.storeBilling);
  const benefits = useOfferBenefits();
  const subscribeDecision = useDecision(PERMISSION.billingSubscribe);
  const checkoutReturn = useCheckoutReturnTracking();
  const view = useBillingView(subscribeDecision, checkoutReturn);
  const checkWithProvider = useProviderSubscriptionCheck(view);
  const { i18n } = useLinguiRuntime();
  const unlock = useUnlock();
  const welcome = useOfferWelcome();
  const { startCheckout, manage, checkAgain, restore } = useCheckoutActions(
    checkoutReturn,
    checkWithProvider
  );
  const refresh = useBillingRefresh(view, checkWithProvider);
  useClearShownCheckoutReturn(view, checkoutReturn);

  return (
    <BillingScreenView
      benefits={benefits()}
      cancellationFeedback={<CancellationFeedbackSection />}
      view={view()}
      offer={SUBSCRIPTION_OFFER}
      locale={i18n().locale}
      formatDate={dateFormatterFor(() => i18n().locale)}
      storePrices={storePrices.prices()}
      storePricesLoading={storePrices.loading()}
      storePricesError={storePrices.error()}
      onRetryStorePrices={storePrices.retry}
      onRefresh={refresh}
      actions={{
        subscribe: (allowDeparture, options) =>
          view().primary === 'subscribe'
            ? startCheckout(allowDeparture, options)
            : Promise.resolve(),
        manage,
        unlock: () => unlock.run(subscribeDecision()),
        checkAgain,
        ...(restore !== undefined ? { restore } : {}),
      }}
      welcome={
        <OfferWelcomeModal
          benefits={benefits()}
          open={offerWelcomeDue({
            state: view().state,
            welcomed: welcome.welcomed(),
          })}
          onClose={() => welcome.dismiss()}
        />
      }
    />
  );
}
