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
import { PLUS_MEMBERSHIP_OFFER } from '@product/billing-shared/plus-membership-offer';
import { useUnlock } from '@product/permissions-client/unlock';
import { useCan, useDecision } from '@product/permissions-client/use-can';
import { usePermissionInputs } from '@product/permissions-client/use-permission-subject';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useHostingInvite } from '@product/spaces-client/hosting-invite';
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
import {
  type MembershipBenefit,
  membershipBenefits,
} from './membership-benefits';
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
import { useNativeStorePrices } from './use-native-store-prices';
import { useProviderMembershipCheck } from './use-provider-membership-check';

function useBillingView(
  subscribe: Accessor<Decision>,
  benefits: Accessor<readonly MembershipBenefit[]>,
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
  const canOffer = () => billingAvailable && benefits().length > 0;
  const canView = useCan(PERMISSION.billingView);
  const canManage = useCan(PERMISSION.billingManage);
  const input = createTimedValue(
    (nowMs): BillingViewInput => ({
      canView: canView(),
      canSubscribe: canOffer() && subscribe().allowed,
      canManage: billingAvailable && canManage(),
      subscribeUnlockLabel:
        canOffer() && subscribe().reason === 'requires_account'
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
        refresh: () => void engine.refreshQueries('changed'),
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
  checkWithProvider: ReturnType<typeof useProviderMembershipCheck>
): () => Promise<void> {
  const engine = useSyncEngine();
  return async () => {
    const current = view();
    const shouldCheckProvider =
      current.online &&
      (current.askProvider || current.tier === 'paid' || current.manage);
    await Promise.all([
      engine.refreshQueries(),
      shouldCheckProvider
        ? checkWithProvider().catch(() => undefined)
        : undefined,
    ]);
  };
}

function useMembershipBenefits(): Accessor<readonly MembershipBenefit[]> {
  const { policy, subject, isLoading } = usePermissionInputs();
  return createMemo(() =>
    isLoading() ? [] : membershipBenefits(policy(), subject().facts)
  );
}

export function BillingScreen(): JSX.Element {
  const env = useOptionalClientEnv();
  const storePrices = useNativeStorePrices(env?.storeBilling);
  const benefits = useMembershipBenefits();
  const subscribeDecision = useDecision(PERMISSION.billingSubscribe);
  const checkoutReturn = useCheckoutReturnTracking();
  const view = useBillingView(subscribeDecision, benefits, checkoutReturn);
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
  const refresh = useBillingRefresh(view, checkWithProvider);
  useClearShownCheckoutReturn(view, checkoutReturn);

  return (
    <BillingScreenView
      benefits={benefits()}
      cancellationFeedback={<CancellationFeedbackSection />}
      view={view()}
      offer={PLUS_MEMBERSHIP_OFFER}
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
        <PlusWelcomeModal
          benefits={benefits()}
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
