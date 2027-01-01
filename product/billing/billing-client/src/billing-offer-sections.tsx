import { dinosaurPreset } from '@platform/dinosaur-pet-client/catalog';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Action,
  useContinuation,
} from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  useDeviceBack,
  useOptionalRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import {
  DinosaurDesigner,
  useAccessContent,
} from '@product/permissions-client/access-content';
import type { OfferBenefit } from '@product/permissions-shared/decide-for-actor';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Match, Show, Switch } from 'solid-js';
import type { PriceSummary } from './billing-view-model';
import { formatMinorUnits } from './billing-view-model';

function PriceInterval(props: {
  readonly interval: PriceSummary['interval'];
}): JSX.Element {
  const copy = useAccessContent();
  return (
    <Switch>
      <Match when={props.interval === 'month'}>{copy.monthly()}</Match>
      <Match when={props.interval === 'year'}>{copy.yearly()}</Match>
    </Switch>
  );
}

function PriceTerms(props: {
  readonly price: PriceSummary;
  readonly locale: string;
  readonly hasDisplayOverride: boolean;
}): JSX.Element {
  const perMonth = (): string =>
    formatMinorUnits(
      props.price.perMonthAmount,
      props.price.currency,
      props.locale
    );
  return (
    <Switch>
      <Match when={props.price.interval === 'month'}>
        <Trans>per month</Trans>
      </Match>
      <Match when={props.price.interval === 'year' && props.hasDisplayOverride}>
        <Trans>per year</Trans>
      </Match>
      <Match
        when={props.price.interval === 'year' && !props.hasDisplayOverride}
      >
        <Trans>per year · {perMonth()}/month</Trans>
      </Match>
    </Switch>
  );
}

function PriceMark(props: {
  readonly price: PriceSummary;
  readonly held: boolean;
  readonly hasDisplayOverride: boolean;
}): JSX.Element {
  return (
    <Show
      when={props.held}
      fallback={
        <Show
          when={!props.hasDisplayOverride ? props.price.savingsPercent : null}
        >
          {(percent) => (
            <Status
              meaning="success"
              label={
                <Phrase purpose="citation" testId={Handles.billingPriceSaving}>
                  <Trans>Save {percent()}%</Trans>
                </Phrase>
              }
            />
          )}
        </Show>
      }
    >
      <Status
        meaning="current"
        label={
          <Phrase purpose="citation">
            <Trans>Your subscription</Trans>
          </Phrase>
        }
      />
    </Show>
  );
}

function PriceRow(props: {
  readonly price: PriceSummary;
  readonly locale: string;
  readonly current: boolean;
  readonly selected: boolean;
  readonly held: boolean;
  readonly onSelect?: (() => void) | undefined;
  readonly displayPriceOverride?: string | undefined;
}): JSX.Element {
  const hasOverride = (): boolean => props.displayPriceOverride !== undefined;
  const amount = (): string =>
    props.displayPriceOverride ??
    formatMinorUnits(
      props.price.unitAmount,
      props.price.currency,
      props.locale
    );
  return (
    <Entry
      behavior="choose"
      whenAvailable={props.onSelect}
      title={<PriceInterval interval={props.price.interval} />}
      description={
        <Phrase purpose="citation" testId={Handles.billingPriceTerms}>
          <PriceTerms
            price={props.price}
            locale={props.locale}
            hasDisplayOverride={hasOverride()}
          />
        </Phrase>
      }
      control={
        <Section purpose="item">
          <PriceMark
            price={props.price}
            held={props.held}
            hasDisplayOverride={hasOverride()}
          />
          <Phrase purpose="price" testId={Handles.billingPriceAmount}>
            {amount()}
          </Phrase>
        </Section>
      }
      selected={props.current || props.selected}
      current={props.current}
      dataSet={{ testid: Handles.billingPrice(props.price.key) }}
    />
  );
}

function PricingNote(props: {
  readonly trialDays: number;
  readonly hasSubscription: boolean;
  readonly exclusiveTax: boolean;
  readonly needsChoice: boolean;
  readonly singleStorePrice: boolean;
}): JSX.Element {
  return (
    <>
      <Switch>
        <Match when={props.needsChoice}>
          <Trans>Choose a billing interval to see what you'll pay.</Trans>
        </Match>
        <Match when={props.singleStorePrice}>
          <Trans>
            Only one billing interval is available in your store right now.
          </Trans>
        </Match>
        <Match when={props.hasSubscription}>
          <Trans>
            Switch between monthly and yearly or cancel anytime from Manage
            subscription.
          </Trans>
        </Match>
        <Match when={props.trialDays > 0}>
          <Trans>
            The subscription starts with a {props.trialDays}-day free trial.
            Switch between monthly and yearly or cancel anytime.
          </Trans>
        </Match>
      </Switch>
      <Show when={props.exclusiveTax}>
        {' '}
        <Narrative purpose="annotation">
          <Trans>Applicable tax is extra.</Trans>
        </Narrative>
      </Show>
    </>
  );
}

function StorePricesError(props: {
  readonly onRetry?: (() => void) | undefined;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Section purpose="actions">
      <Alert severity="error">
        <Trans>
          Store prices couldn't be loaded right now. Check your connection and
          try again.
        </Trans>
      </Alert>
      <Show when={props.onRetry}>
        {(retry) => (
          <Action
            scope="step"
            purpose="alternative"
            label={t`Try again`}
            task="refresh"
            run={() => retry()()}
          />
        )}
      </Show>
    </Section>
  );
}

type BillingPricingProps = {
  readonly prices: readonly PriceSummary[];
  readonly locale: string;
  readonly currentPriceKey: string | null;
  readonly selectedPriceKey?: string | undefined;
  readonly onSelectPrice?: ((priceKey: string) => void) | undefined;
  readonly trialDays: number;
  /** A live subscription: its billing interval is named and the trial is not offered again. */
  readonly hasSubscription: boolean;
  readonly storePrices?: Readonly<Record<string, string>> | undefined;
  readonly storePricesError?: boolean | undefined;
  readonly onRetryStorePrices?: (() => void) | undefined;
};

function priceNote(props: BillingPricingProps): JSX.Element {
  const needsChoice = () =>
    props.selectedPriceKey !== undefined &&
    !props.prices.some((price) => price.key === props.selectedPriceKey);
  const singleStorePrice = () =>
    props.storePrices !== undefined && props.prices.length === 1;
  const exclusiveTax = (): boolean =>
    !props.storePricesError &&
    props.storePrices === undefined &&
    props.prices.some((price) => price.taxBehavior === 'exclusive');
  const hasNote = (): boolean =>
    !props.storePricesError &&
    (singleStorePrice() ||
      needsChoice() ||
      props.hasSubscription ||
      props.trialDays > 0 ||
      exclusiveTax());
  return hasNote() ? (
    <PricingNote
      trialDays={props.trialDays}
      hasSubscription={props.hasSubscription}
      exclusiveTax={exclusiveTax()}
      needsChoice={needsChoice()}
      singleStorePrice={singleStorePrice()}
    />
  ) : undefined;
}

export function BillingPricing(props: BillingPricingProps): JSX.Element {
  const copy = useAccessContent();
  return (
    <Collection
      scope="topic"
      title={copy.pricingTitle()}
      note={priceNote(props)}
      dataSet={{ testid: Handles.billingPricing }}
    >
      <Show
        when={!props.storePricesError}
        fallback={<StorePricesError onRetry={props.onRetryStorePrices} />}
      >
        <For each={props.prices}>
          {(price) => (
            <PriceRow
              price={price}
              locale={props.locale}
              current={price.key === props.currentPriceKey}
              selected={
                !props.hasSubscription && price.key === props.selectedPriceKey
              }
              held={
                props.hasSubscription && price.key === props.currentPriceKey
              }
              onSelect={
                props.onSelectPrice !== undefined
                  ? () => props.onSelectPrice?.(price.key)
                  : undefined
              }
              displayPriceOverride={props.storePrices?.[price.key]}
            />
          )}
        </For>
      </Show>
    </Collection>
  );
}

function PetPreview(props: { readonly close: () => void }): JSX.Element {
  const [look, choose] = createSignal(dinosaurPreset('classic'));
  useDeviceBack(() => props.close, '/more');
  return (
    <Section purpose="preference">
      <Narrative purpose="guidance">
        <Trans>
          Preview only. Changes aren't saved. You won't be charged or start a
          trial.
        </Trans>
      </Narrative>
      <DinosaurDesigner name={FIRST_PET.name} look={look()} change={choose} />
      <Action
        purpose="alternative"
        task="back"
        label={<Trans>Back to billing</Trans>}
        run={props.close}
      />
    </Section>
  );
}

function PetPreviewAction(): JSX.Element {
  const [open, setOpen] = createSignal(false);
  const launcher = useContinuation();
  const close = () => {
    setOpen(false);
    launcher.resume();
  };
  return (
    <Section purpose="prompt">
      <Action
        purpose="support"
        task="reveal"
        opens="dialog"
        expanded={open()}
        label={<Trans>Preview dinosaur</Trans>}
        run={() => setOpen(true)}
        continuation={launcher}
      />
      <Surface
        purpose="setup"
        visible={open()}
        onClose={close}
        title={<Trans>Dinosaur preview</Trans>}
      >
        <Show when={open()}>
          <PetPreview close={close} />
        </Show>
      </Surface>
    </Section>
  );
}

function EditProfileAppearance(props: { dinosaur: boolean }): JSX.Element {
  const router = useOptionalRouter();
  if (!router) return null;
  return (
    <Entry
      behavior="visit"
      title={
        props.dinosaur ? (
          <Trans>Open dinosaur studio</Trans>
        ) : (
          <Trans>Edit profile appearance</Trans>
        )
      }
      href={props.dinosaur ? '/profile/avatar' : '/profile/edit'}
      navigate={router.push}
      topic="appearanceSettings"
    />
  );
}

export function BillingBenefits(props: {
  readonly benefits: readonly OfferBenefit[];
  readonly active: boolean;
}): JSX.Element {
  const copy = useAccessContent();
  const profile = () => props.benefits.includes(PERMISSION.profileCustomizePet);
  return (
    <Show
      when={props.benefits.length > 0}
      fallback={<Narrative purpose="body">{copy.summary()}</Narrative>}
    >
      <Collection
        scope="topic"
        title={copy.headline()}
        note={copy.summary()}
        dataSet={{ testid: Handles.billingBenefits }}
      >
        <For each={props.benefits}>
          {(benefit) => (
            <Entry
              behavior="read"
              title={copy.benefit(benefit)}
              benefit
              topic="entitlement"
            />
          )}
        </For>
        <Show when={profile() && !props.active}>
          <PetPreviewAction />
        </Show>
        <Show
          when={
            props.active &&
            (profile() || props.benefits.includes(PERMISSION.profileShowBadge))
          }
        >
          <EditProfileAppearance dinosaur={profile()} />
        </Show>
      </Collection>
    </Show>
  );
}
