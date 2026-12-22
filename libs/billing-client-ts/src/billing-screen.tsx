import { useClientConfig } from '@libs/app-config-client-ts/use-client-config';
import { useOptionalClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { useCurrentUser } from '@libs/auth-client-ts/use-current-user';
import { PLUS_MEMBERSHIP_OFFER } from '@libs/billing-shared-ts/plus-membership-offer';
import { useUnlock } from '@libs/permissions-client-ts/unlock';
import { useCan, useDecision } from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useHostingInvite } from '@libs/spaces-client-ts/hosting-invite';
import {
  CHECKOUT_RETURN_PARAM,
  isPaidCheckoutReturn,
} from '@pkgs/billing-root-shared-ts/checkout-return';
import type { StoreBillingPort } from '@pkgs/billing-root-shared-ts/store-billing-port';
import { createTimedValue, useClock } from '@pkgs/clock-client-ts/solid';
import { dateTimeFormat } from '@pkgs/intl-format-client-ts/intl-format';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useLingui as useLinguiRuntime } from '@pkgs/lingui-solid-client-ts/runtime';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import {
  useLocalSearchParams,
  useOpenExternalUrl,
  usePathname,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
  type Setter,
  untrack,
} from 'solid-js';
import type { SubscribeOptions } from './billing-plan-actions';
import { BillingScreenView } from './billing-screen-view';
import type { BillingView, BillingViewInput } from './billing-view-model';
import { billingViewChangesAtMs, buildBillingView } from './billing-view-model';
import { CancellationFeedbackSection } from './cancellation-feedback-section';
import { type CheckoutReturn, useCheckoutReturn } from './checkout-return';
import { confirmCheckoutReturn } from './confirm-checkout-return';
import { manageMembership } from './manage-membership';
import { openCheckout } from './open-checkout';
import { usePlusWelcome } from './plus-welcome';
import { PlusWelcomeModal } from './plus-welcome-modal';
import { plusWelcomeDue } from './plus-welcome-state';
import {
  useConfirmCheckout,
  useManageSubscription,
  useSubscribe,
} from './use-billing-operations';
import { useMyMembershipRow } from './use-billing-summary';
import { useProviderMembershipCheck } from './use-provider-membership-check';

function useBillingView(
  subscribe: Accessor<Decision>,
  checkoutReturn: CheckoutReturn
): Accessor<BillingView> {
  const membership = useMyMembershipRow();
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
      subscribeUnlockLabel: billingAvailable
        ? (unlock.label(subscribe()) ?? null)
        : null,
      hasCustomer:
        currentUser.billingCustomerId !== null ||
        (storeBilling !== undefined && membership.row() !== null),
      row: membership.row(),
      trialEligible: membership.trialEligible(),
      nowMs,
      graceMs: config().billing_grace_period_ms,
      confirmedAtMs: engine.status().lastSyncedAtMs,
      online: engine.status().online,
      loading:
        membership.loading() ||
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
        refresh: () => void engine.refreshQueries(),
      });
    }
  );
  return checkoutReturn;
}

function useAwaitingPlusClear(
  view: Accessor<BillingView>,
  invite: ReturnType<typeof useHostingInvite>
): Setter<boolean> {
  const [awaitingPlus, setAwaitingPlus] = createSignal(false);
  createEffect(
    () => awaitingPlus() && view().tier === 'paid',
    (paid) => {
      if (!paid) return;
      invite.clear();
      setAwaitingPlus(false);
    }
  );
  return setAwaitingPlus;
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
    (membershipShown) => {
      if (membershipShown) checkoutReturn.clear();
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
  readonly setAwaitingPlus: Setter<boolean>;
  readonly accountId: string;
  readonly priceKey: string;
}): Promise<void> {
  const proof = await args.storeBilling.purchase({
    priceKey: args.priceKey,
    accountId: args.accountId,
  });
  if (proof === null) return;
  args.setAwaitingPlus(true);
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
  readonly setAwaitingPlus: Setter<boolean>;
  readonly allowDeparture: () => void;
  readonly options?: SubscribeOptions | undefined;
}): Promise<void> {
  const priceKey =
    args.options?.priceKey ?? PLUS_MEMBERSHIP_OFFER.defaultPriceKey;
  if (args.storeBilling !== undefined) {
    if (args.accountId.length === 0) {
      return Promise.reject(new Error(args.signInRequiredMessage));
    }
    return verifyStorePurchase({
      storeBilling: args.storeBilling,
      confirm: args.confirm,
      refresh: args.refresh,
      setAwaitingPlus: args.setAwaitingPlus,
      accountId: args.accountId,
      priceKey,
    });
  }
  const currency = args.options?.currency;
  return openCheckout({
    setAwaiting: args.setAwaitingPlus,
    start: () =>
      args.subscribe({
        returnUrl: `${args.origin()}${PLUS_MEMBERSHIP_OFFER.portal.defaultReturnUrlPath}`,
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
  setAwaitingPlus: Setter<boolean>,
  checkoutReturn: CheckoutReturn,
  checkWithProvider: ReturnType<typeof useProviderMembershipCheck>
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
  const membership = useMyMembershipRow();
  const refresh = (): void => {
    void engine.refreshQueries();
  };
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
      setAwaitingPlus,
      allowDeparture,
      options,
    });
  const manage = (allowDeparture: () => void): Promise<void> =>
    manageMembership({
      storeBilling,
      hostedBillingAvailable: env?.hostedBillingAvailable !== false,
      membershipProvider: membership.row()?.provider ?? null,
      openPortal: () => hostedManage(allowDeparture),
    });
  const checkAgain = (): void => {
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

type NativeStorePrices = {
  readonly prices: Accessor<Readonly<Record<string, string>> | undefined>;
  readonly error: Accessor<boolean>;
  readonly retry: () => void;
};

function useNativeStorePrices(
  storeBilling: StoreBillingPort | undefined
): NativeStorePrices {
  const [prices, setPrices] = createSignal<
    Readonly<Record<string, string>> | undefined
  >(undefined);
  const [error, setError] = createSignal(false);
  const [attempt, setAttempt] = createSignal(0);
  createEffect(
    () => [storeBilling, attempt()] as const,
    ([billing]) => {
      if (billing === undefined) {
        setPrices(undefined);
        setError(false);
        return;
      }
      let active = true;
      setError(false);
      void billing
        .loadProducts(PLUS_MEMBERSHIP_OFFER.switchablePriceKeys)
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
    error,
    retry: () => setAttempt((count) => count + 1),
  };
}

export function BillingScreen(): JSX.Element {
  const env = useOptionalClientEnv();
  const storePrices = useNativeStorePrices(env?.storeBilling);
  const subscribeDecision = useDecision(PERMISSION.billingSubscribe);
  const checkoutReturn = useCheckoutReturnTracking();
  const view = useBillingView(subscribeDecision, checkoutReturn);
  const checkWithProvider = useProviderMembershipCheck(view);
  const { i18n } = useLinguiRuntime();
  const unlock = useUnlock();
  const invite = useHostingInvite();
  const welcome = usePlusWelcome();
  const setAwaitingPlus = useAwaitingPlusClear(view, invite);
  const { startCheckout, manage, checkAgain, restore } = useCheckoutActions(
    setAwaitingPlus,
    checkoutReturn,
    checkWithProvider
  );
  const engine = useSyncEngine();
  const refresh = async (): Promise<void> => {
    const current = view();
    const shouldCheckProvider =
      current.askProvider || current.tier === 'paid' || current.manage;
    await Promise.all([
      engine.refreshQueries(),
      shouldCheckProvider
        ? checkWithProvider().catch(() => undefined)
        : undefined,
    ]);
  };
  useClearShownCheckoutReturn(view, checkoutReturn);

  return (
    <BillingScreenView
      cancellationFeedback={<CancellationFeedbackSection />}
      view={view()}
      offer={PLUS_MEMBERSHIP_OFFER}
      locale={i18n().locale}
      formatDate={dateFormatterFor(() => i18n().locale)}
      storePrices={storePrices.prices()}
      storePricesError={storePrices.error()}
      onRetryStorePrices={storePrices.retry}
      onRefresh={refresh}
      actions={{
        subscribe: startCheckout,
        manage,
        unlock: () => unlock.run(subscribeDecision()),
        checkAgain,
        ...(restore !== undefined ? { restore } : {}),
      }}
      welcome={
        <PlusWelcomeModal
          open={plusWelcomeDue({
            state: view().state,
            welcomed: welcome.welcomed(),
          })}
          onClose={() => welcome.dismiss()}
        />
      }
    />
  );
}
