import { createTimedValue, useClock } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useLinguiRuntime } from '@platform/lingui-solid-client/runtime';
import type { StoreBillingPort } from '@platform/payments-shared/offer';
import {
  CHECKOUT_RETURN_PARAM,
  isPaidCheckoutReturn,
} from '@platform/payments-shared/subscription';
import type { Decision } from '@platform/policy-shared/decision';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import type { WhilePersonDecides } from '@platform/ui-semantic-client/semantic-action';
import {
  useLocalSearchParams,
  useOpenExternalUrl,
  usePathname,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { useLiveSocket } from '@product/app-env-client/server-need';
import { useCurrentUser } from '@product/auth-client/use-current-user';
import { SUBSCRIPTION_OFFER } from '@product/billing-shared/subscription-offer';
import { useOfferBenefits } from '@product/permissions-client/access-content';
import { useUnlock } from '@product/permissions-client/unlock';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, untrack } from 'solid-js';
import { BillingScreenView } from './billing-screen-view';
import type { BillingView, BillingViewInput } from './billing-view-model';
import {
  billingViewChangesAtMs,
  buildBillingView,
  HELD_SUBSCRIPTION,
} from './billing-view-model';
import { CancellationFeedbackSection } from './cancellation-feedback-section';
import { type CheckoutReturn, useCheckoutReturn } from './checkout-return';
import { confirmCheckoutReturn } from './confirm-checkout-return';
import {
  buyInStore,
  confirmForRestore,
  manageSubscription,
  restoreFromStore,
} from './manage-subscription';
import { useOfferWelcome } from './offer-welcome';
import { OfferWelcomeModal } from './offer-welcome-modal';
import { offerWelcomeDue } from './offer-welcome-state';
import { openCheckout } from './open-checkout';
import type { BillingActions, SubscribeOptions } from './subscription-actions';
import {
  useConfirmCheckout,
  useManageSubscription,
  useSubscribe,
} from './use-billing-operations';
import { useMySubscriptionRow } from './use-billing-summary';
import { useNativeStorePrices } from './use-native-store-prices';
import { useProviderSubscriptionCheck } from './use-provider-subscription-check';
import { useBillingLocale } from './wall-billing-locale';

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
  const canSubscribe = () =>
    billingAvailable && checkoutReturn.ready() && subscribe().allowed;
  const input = createTimedValue(
    (nowMs): BillingViewInput => ({
      canView: canView(),
      canSubscribe: canSubscribe(),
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
  useLiveSocket(
    'billing',
    () => input().canView && input().canManage && input().online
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
  createSteadyEffect(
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
  createSteadyEffect(
    () => {
      const state = view().state;
      if (checkoutReturn.returnedAtMs() === null) return false;
      return HELD_SUBSCRIPTION.has(state);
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

type CheckoutActions = Pick<
  BillingActions,
  'manage' | 'checkAgain' | 'restore'
> & {
  readonly startCheckout: BillingActions['subscribe'];
};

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
  readonly options: SubscribeOptions;
  readonly whilePersonDecides: WhilePersonDecides;
}): Promise<void> {
  const priceKey = args.options.priceKey ?? SUBSCRIPTION_OFFER.defaultPriceKey;
  if (args.storeBilling !== undefined) {
    if (args.accountId.length === 0) {
      return Promise.reject(new Error(args.signInRequiredMessage));
    }
    return buyInStore({
      storeBilling: args.storeBilling,
      confirm: args.confirm,
      refresh: args.refresh,
      accountId: args.accountId,
      priceKey,
      whilePersonDecides: args.whilePersonDecides,
    });
  }
  const { currency } = args.options;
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

function useCheckAgain(
  checkWithProvider: ReturnType<typeof useProviderSubscriptionCheck>
): BillingActions['checkAgain'] {
  const engine = useSyncEngine();
  return async () => {
    if (!engine.status().online) return false;
    const [provider, sync] = await Promise.allSettled([
      checkWithProvider(),
      engine.refreshQueries(),
    ]);
    return (
      provider.status === 'fulfilled' &&
      provider.value &&
      sync.status === 'fulfilled'
    );
  };
}

function useCheckoutActions(
  checkWithProvider: ReturnType<typeof useProviderSubscriptionCheck>,
  checkoutReturn: CheckoutReturn
): CheckoutActions {
  const clock = useClock();
  const { t } = useLingui();
  const env = useOptionalClientEnv();
  const storeBilling = env?.storeBilling;
  const currentUser = useCurrentUser();
  const subscribe = useSubscribe();
  const confirm = useConfirmCheckout();
  const hostedManage = useManageSubscription();
  const openExternalUrl = useOpenExternalUrl();
  const engine = useSyncEngine();
  const subscription = useMySubscriptionRow();
  const refresh = (): void => void engine.refreshQueries();
  const startCheckout: BillingActions['subscribe'] = (
    allowDeparture,
    options,
    whilePersonDecides
  ) =>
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
      whilePersonDecides,
    });
  const manage = (allowDeparture: () => void): Promise<void> =>
    manageSubscription({
      storeBilling,
      hostedBillingAvailable: env?.hostedBillingAvailable !== false,
      subscriptionProvider: subscription.row()?.provider ?? null,
      openPortal: () => hostedManage(allowDeparture),
    });
  const checkAgain = useCheckAgain(checkWithProvider);
  if (storeBilling === undefined) return { startCheckout, manage, checkAgain };
  const restore: BillingActions['restore'] = (whilePersonDecides) =>
    restoreFromStore({
      storeBilling,
      confirm: confirmForRestore({
        confirm,
        accountId: () => currentUser.id,
        checkoutReturn,
        now: () => clock.now(),
      }),
      refresh,
      whilePersonDecides,
    });
  return { startCheckout, manage, checkAgain, restore };
}

export function BillingScreen(): JSX.Element {
  const env = useOptionalClientEnv();
  const storePrices = useNativeStorePrices(env?.storeBilling);
  const billingLocale = env?.storeBilling ? undefined : useBillingLocale();
  const benefits = useOfferBenefits();
  const subscribeDecision = useDecision(PERMISSION.billingSubscribe);
  const checkoutReturn = useCheckoutReturnTracking();
  const view = useBillingView(subscribeDecision, checkoutReturn);
  const checkWithProvider = useProviderSubscriptionCheck(view);
  const { i18n } = useLinguiRuntime();
  const unlock = useUnlock();
  const welcome = useOfferWelcome();
  const { startCheckout, manage, checkAgain, restore } = useCheckoutActions(
    checkWithProvider,
    checkoutReturn
  );
  useClearShownCheckoutReturn(view, checkoutReturn);

  return (
    <BillingScreenView
      benefits={benefits()}
      cancellationFeedback={(done) => (
        <CancellationFeedbackSection onDone={done} />
      )}
      view={view()}
      offer={SUBSCRIPTION_OFFER}
      locale={i18n().locale}
      billingLocale={billingLocale?.()}
      formatDate={dateFormatterFor(() => i18n().locale)}
      storePrices={storePrices.prices()}
      storePricesLoading={storePrices.loading()}
      storePricesError={storePrices.error()}
      onRetryStorePrices={storePrices.retry}
      actions={{
        subscribe: (allowDeparture, options, whilePersonDecides) =>
          view().primary === 'subscribe'
            ? startCheckout(allowDeparture, options, whilePersonDecides)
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
