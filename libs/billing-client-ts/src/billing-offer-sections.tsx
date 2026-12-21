import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { Handles } from '@libs/test-ids-shared-ts/handles';
import { Trans } from '@pkgs/lingui-solid-client-ts/macro';
import {
  Collection,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';

import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';

import type { JSX } from '@solidjs/web';
import { For, Match, Show, Switch } from 'solid-js';
import type { PriceSummary } from './billing-view-model';
import { formatMinorUnits } from './billing-view-model';

function PriceInterval(props: {
  readonly interval: PriceSummary['interval'];
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.interval === 'month'}>
        <Trans>Monthly</Trans>
      </Match>
      <Match when={props.interval === 'year'}>
        <Trans>Yearly</Trans>
      </Match>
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
}): JSX.Element {
  return (
    <Show
      when={props.held}
      fallback={
        <Show when={props.price.savingsPercent}>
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
            <Trans>Your plan</Trans>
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
  readonly held: boolean;
  readonly displayPriceOverride?: string | undefined;
}): JSX.Element {
  const amount = (): string =>
    props.displayPriceOverride ??
    formatMinorUnits(
      props.price.unitAmount,
      props.price.currency,
      props.locale
    );
  return (
    <Entry
      behavior="read"
      title={<PriceInterval interval={props.price.interval} />}
      description={
        <Phrase purpose="citation" testId={Handles.billingPriceTerms}>
          <PriceTerms
            price={props.price}
            locale={props.locale}
            hasDisplayOverride={props.displayPriceOverride !== undefined}
          />
        </Phrase>
      }
      control={
        <Section purpose="item">
          <PriceMark price={props.price} held={props.held} />
          <Phrase purpose="price" testId={Handles.billingPriceAmount}>
            {amount()}
          </Phrase>
        </Section>
      }
      selected={props.current}
      current={props.current}
      dataSet={{ testid: Handles.billingPrice(props.price.key) }}
    />
  );
}

function PricingNote(props: {
  readonly trialDays: number;
  readonly member: boolean;
}): JSX.Element {
  return (
    <Switch>
      <Match when={props.member}>
        <Trans>
          Switch between monthly and yearly or cancel anytime from Manage
          subscription.
        </Trans>
      </Match>
      <Match when={props.trialDays > 0}>
        <Trans>
          Every plan starts with a {props.trialDays}-day free trial. Switch
          between monthly and yearly or cancel anytime.
        </Trans>
      </Match>
    </Switch>
  );
}

export function BillingPricing(props: {
  readonly prices: readonly PriceSummary[];
  readonly locale: string;
  readonly currentPriceKey: string | null;
  readonly trialDays: number;
  /** A live membership: its plan is named and the trial is not offered again. */
  readonly member: boolean;
  readonly storePrices?: Readonly<Record<string, string>> | undefined;
}): JSX.Element {
  return (
    <Collection
      scope="topic"
      title={<Trans>Plans</Trans>}
      note={
        props.member || props.trialDays > 0 ? (
          <PricingNote trialDays={props.trialDays} member={props.member} />
        ) : undefined
      }
      dataSet={{ testid: Handles.billingPricing }}
    >
      <For each={props.prices}>
        {(price) => (
          <PriceRow
            price={price}
            locale={props.locale}
            current={price.key === props.currentPriceKey}
            held={props.member && price.key === props.currentPriceKey}
            displayPriceOverride={props.storePrices?.[price.key]}
          />
        )}
      </For>
    </Collection>
  );
}

function Benefit(props: { readonly title: JSX.Element }): JSX.Element {
  return (
    <Entry behavior="read" title={props.title} benefit topic="entitlement" />
  );
}

export function BillingBenefits(): JSX.Element {
  const productName = PRODUCT_NAME;
  return (
    <Collection
      scope="topic"
      title={<Trans>What Plus includes</Trans>}
      dataSet={{ testid: Handles.billingBenefits }}
    >
      <Benefit
        title={<Trans>Unlimited access to {productName} servers</Trans>}
      />
      <Benefit title={<Trans>Host as many spaces as you like at once</Trans>} />
      <Benefit
        title={
          <Trans>Everything in the free plan, synced across your devices</Trans>
        }
      />
      <Benefit title={<Trans>Manage or cancel anytime</Trans>} />
    </Collection>
  );
}
