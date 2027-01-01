import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import { DinosaurDesigner as PetDesigner } from '@platform/ui-semantic-client/semantic-portrait';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  Selection,
} from '@platform/ui-semantic-client/semantic-selection';
import { useOptionalRandom } from '@platform/uuid-client/solid';
import {
  type OfferBenefit,
  offerBenefits,
} from '@product/permissions-shared/decide-for-actor';
import type { DinosaurLook } from '@product/permissions-shared/dinosaur';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { ACCESS_CONTENT } from '@product/product-identity-shared/product-identity';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, Show } from 'solid-js';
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
  const benefits = {
    [PERMISSION.profileShowBadge]: () =>
      text(
        'badgeBenefit',
        t`An optional profile badge, hidden until you turn it on`
      ),
    [PERMISSION.profileCustomizePet]: () =>
      text(
        'petBenefit',
        t`Make your dinosaur avatar your own. Choose its features, colors and accessories.`
      ),
  };
  return {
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
        t({ id: 'offer.summary', message: `${ACCESS_CONTENT.description}` })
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

type DesignerProps = {
  name: string;
  look: DinosaurLook;
  change: (look: DinosaurLook) => void;
  disabled?: boolean;
  tools?: JSX.Element;
  studioDetails?: () => JSX.Element;
};

function DesignerTools(props: {
  designer: DesignerProps;
  next: () => void;
  shuffle: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const controls = () => (
    <Section purpose="preference">
      {props.designer.tools}
      <Section purpose="identity">
        <Action
          purpose="support"
          label={t`Next preset`}
          disabled={props.designer.disabled}
          run={props.next}
          dataSet={{ testid: 'pet-next-look' }}
        />
        <Action
          purpose="support"
          task="shuffle"
          label={t`Shuffle`}
          disabled={props.designer.disabled}
          run={props.shuffle}
          dataSet={{ testid: 'pet-shuffle' }}
        />
      </Section>
    </Section>
  );
  return (
    <Show when={props.designer.studioDetails} fallback={controls()}>
      <Details
        purpose="alternatives"
        title={t`Presets and history`}
        toggleTestId="pet-tools"
      >
        {controls()}
      </Details>
    </Show>
  );
}

export function DinosaurDesigner(props: DesignerProps): JSX.Element {
  const { t } = useLingui();
  const random = useOptionalRandom();
  return (
    <PetDesigner
      look={props.look}
      change={props.change}
      disabled={props.disabled}
      accessibleName={t`Pet ${props.name}`}
      random={random}
      studioDetails={props.studioDetails}
      actions={({ next, shuffle }) => (
        <DesignerTools designer={props} next={next} shuffle={shuffle} />
      )}
      parts={({ options, value, change }) =>
        props.studioDetails ? (
          <Selection
            purpose="answer"
            labelledByHeading
            accessibleName={t`Customize`}
            question={t`Customize`}
            options={options().map(({ key, label, testid }) => ({
              value: key,
              label,
              dataSet: { testid },
            }))}
            value={value()}
            change={change}
            disabled={props.disabled}
            inputDataSet={{ testid: 'pet-category' }}
          />
        ) : (
          <Choice
            purpose="preference"
            accessibleName={t`Customize`}
            options={options()}
            value={value()}
            change={change}
            disabled={props.disabled}
          />
        )
      }
    />
  );
}
