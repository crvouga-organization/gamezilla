import { useLingui } from '@platform/lingui-solid-client/macro';
import type { AppearanceTheme } from '@product/permissions-shared/appearance-themes';
import {
  type OfferBenefit,
  offerBenefits,
} from '@product/permissions-shared/decide-for-actor';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { ACCESS_CONTENT } from '@product/product-identity-shared/product-identity';
import { type Accessor, createMemo } from 'solid-js';
import { usePermissionInputs } from './use-permission-subject';

export function useOfferBenefits(): Accessor<readonly OfferBenefit[]> {
  const { policy, subject, isLoading } = usePermissionInputs();
  return createMemo(() =>
    isLoading() ? [] : offerBenefits(policy(), subject().facts)
  );
}

function useFeatureCopy() {
  const { t } = useLingui();
  const { text } = ACCESS_CONTENT;
  const themes = {
    default: () => text('defaultTheme', t`Default`),
    twilight: () => text('twilightTheme', t`Twilight`),
    aurora: () => text('auroraTheme', t`Aurora`),
  };
  const benefits = {
    [PERMISSION.profileShowBadge]: () =>
      text(
        'badgeBenefit',
        t`An optional profile badge, hidden until you turn it on`
      ),
    [PERMISSION.profileApplyTheme]: () =>
      text('profileThemeBenefit', t`Exclusive themes for your profile`),
    [PERMISSION.spacesApplyTheme]: () =>
      text(
        'spaceThemeBenefit',
        t`Exclusive themes everyone can see in spaces you host`
      ),
  };
  return {
    theme: (key: AppearanceTheme) => themes[key](),
    benefit: (key: OfferBenefit) => benefits[key](),
  };
}

export function useAccessContent() {
  const { t } = useLingui();
  const { text } = ACCESS_CONTENT;
  const name = () => t({ id: 'offer.name', message: `${ACCESS_CONTENT.name}` });
  const badge = () =>
    ACCESS_CONTENT.badge === ACCESS_CONTENT.name
      ? name()
      : t({ id: 'profile.badge', message: `${ACCESS_CONTENT.badge}` });
  return {
    get name() {
      return name();
    },
    get badge() {
      return badge();
    },
    ...useFeatureCopy(),
    badgePreview: () => text('badgePreview', t`Badge preview`),
    badgePreviewHint: () =>
      text(
        'badgePreviewHint',
        t`The badge stays hidden until you choose to show it.`
      ),
    badgeToggle: () => text('badgeToggle', t`Show my ${badge()} badge`),
    badgeHint: () =>
      text('badgeHint', t`Show the badge beside your profile details.`),
    badgeHidden: () =>
      text(
        'badgeHidden',
        t`Your badge is hidden. Turn this off to clear your saved choice.`
      ),
    headline: () => text('headline', t`What ${name()} includes`),
    summary: () =>
      text(
        'summary',
        t`Everyone can play and host games for free without ads.`
      ),
    welcomeTitle: () => text('welcomeTitle', t`Welcome, ${name()}!`),
    welcomeBody: () =>
      text(
        'welcomeBody',
        t`Thanks for helping everyone play for free without ads.`
      ),
    action: () => text('action', t`Become a ${name()}`),
    trialAction: (days: number) =>
      text('trialAction', t`Start ${days}-day free trial`, days),
    noEntitlementLabel: () => text('noEntitlementLabel', t`Free`),
    noSubscriptionTitle: () => text('noSubscriptionTitle', t`No subscription`),
    pausedTitle: () => text('pausedTitle', t`${name()} paused`),
    billingDescription: () =>
      text('billingDescription', t`Subscription and payments`),
    pricingTitle: () => text('pricingTitle', t`Billing options`),
    monthly: () => text('monthly', t`Monthly`),
    yearly: () => text('yearly', t`Yearly`),
  };
}
