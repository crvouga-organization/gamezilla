import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Collection,
  CollectionContext,
  Entry,
} from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Page } from '@pkgs/ui-semantic-client-ts/semantic-page';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Alert, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Status } from '@pkgs/ui-semantic-client-ts/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type UsageQuotaRow = {
  readonly remaining: number | null;
  readonly limit: number | null;
};

export type UsageHostedSpacesRow = {
  readonly active: number;
  readonly limit: number | null;
};

export type UsageRechargeState = {
  readonly available: boolean;
  readonly busy: boolean;
  readonly failed: boolean;
  readonly onWatchAd: () => void;
};

export type UsageScreenViewProps = {
  readonly isLoading: boolean;
  readonly online: boolean;
  readonly matchedGames: UsageQuotaRow;
  readonly onlineGames: UsageQuotaRow;
  readonly puzzlesPlayed: UsageQuotaRow;
  readonly ratedPuzzles: UsageQuotaRow;
  readonly puzzleHints: UsageQuotaRow;
  readonly hostedSpaces: UsageHostedSpacesRow;
  readonly recharge: UsageRechargeState | null;
  readonly canSubscribe: boolean;
  readonly canSignIn: boolean;
  readonly onOpenBilling: () => void;
  readonly onSignIn: () => void;
};

function QuotaStatus(props: { readonly row: UsageQuotaRow }): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.row.limit !== null}
      fallback={
        <Status
          meaning="membership"
          subject="entitlement"
          label={t`Unlimited`}
        />
      }
    >
      <Status
        meaning={(props.row.remaining ?? 0) === 0 ? 'warning' : 'neutral'}
        subject="fact"
        label={t`${props.row.remaining ?? 0} / ${props.row.limit ?? 0}`}
      />
    </Show>
  );
}

function HostedSpacesStatus(props: {
  readonly row: UsageHostedSpacesRow;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.row.limit !== null}
      fallback={
        <Status
          meaning="membership"
          subject="entitlement"
          label={t`Unlimited`}
        />
      }
    >
      <Status
        meaning={
          props.row.active >= (props.row.limit ?? 0) ? 'warning' : 'neutral'
        }
        subject="fact"
        label={t`${props.row.active} / ${props.row.limit ?? 0}`}
      />
    </Show>
  );
}

type QuotaTopic =
  | 'gameChoices'
  | 'connected'
  | 'puzzleCatalog'
  | 'ratedPlay'
  | 'viewSettings';

function QuotaUsageEntry(props: {
  readonly topic: QuotaTopic;
  readonly title: string;
  readonly unlimitedText: string;
  readonly row: UsageQuotaRow;
  readonly testid: string;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Entry
      behavior="read"
      topic={props.topic}
      title={props.title}
      description={
        props.row.limit === null
          ? props.unlimitedText
          : t`Resets at midnight UTC`
      }
      value={<QuotaStatus row={props.row} />}
      dataSet={{ testid: props.testid }}
    />
  );
}

function HostedSpacesUsageEntry(props: {
  readonly row: UsageHostedSpacesRow;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Entry
      behavior="read"
      topic="playTogether"
      title={t`Hosted spaces`}
      description={
        props.row.limit === null
          ? t`Host as many spaces as you like`
          : t`Active spaces hosted at once`
      }
      value={<HostedSpacesStatus row={props.row} />}
      dataSet={{ testid: 'usage-hosted-spaces' }}
    />
  );
}

function UsageSummarySection(props: {
  readonly matchedGames: UsageQuotaRow;
  readonly onlineGames: UsageQuotaRow;
  readonly puzzlesPlayed: UsageQuotaRow;
  readonly ratedPuzzles: UsageQuotaRow;
  readonly puzzleHints: UsageQuotaRow;
  readonly hostedSpaces: UsageHostedSpacesRow;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Collection
      scope="topic"
      title={t`Daily usage`}
      summary={t`Your limits and remaining allowance`}
    >
      <QuotaUsageEntry
        topic="gameChoices"
        title={t`Matched games`}
        unlimitedText={t`Included with Plus`}
        row={props.matchedGames}
        testid="usage-matched-games"
      />
      <QuotaUsageEntry
        topic="connected"
        title={t`Online games`}
        unlimitedText={t`Included with Plus`}
        row={props.onlineGames}
        testid="usage-online-games"
      />
      <QuotaUsageEntry
        topic="puzzleCatalog"
        title={t`Puzzles played`}
        unlimitedText={t`Unlimited daily puzzles`}
        row={props.puzzlesPlayed}
        testid="usage-puzzles-played"
      />
      <QuotaUsageEntry
        topic="ratedPlay"
        title={t`Rated puzzles`}
        unlimitedText={t`Unlimited daily puzzles`}
        row={props.ratedPuzzles}
        testid="usage-rated-puzzles"
      />
      <QuotaUsageEntry
        topic="viewSettings"
        title={t`Puzzle hints`}
        unlimitedText={t`Unlimited daily hints`}
        row={props.puzzleHints}
        testid="usage-puzzle-hints"
      />
      <HostedSpacesUsageEntry row={props.hostedSpaces} />
    </Collection>
  );
}

function UsageRechargeAlerts(props: {
  readonly online: boolean;
  readonly recharge: UsageRechargeState | null;
}): JSX.Element {
  return (
    <>
      <Show when={!props.online && props.recharge !== null}>
        <Alert cause="offline">
          <Trans>Reconnect to watch an ad and add more matched games.</Trans>
        </Alert>
      </Show>
      <Show when={props.recharge?.failed === true}>
        <Alert severity="error" dataSet={{ testid: 'usage-ad-error' }}>
          <Trans>
            The ad or reward could not be completed. Try again or come back at
            midnight UTC.
          </Trans>
        </Alert>
      </Show>
    </>
  );
}

function UsageRechargeActions(props: {
  readonly online: boolean;
  readonly recharge: UsageRechargeState | null;
  readonly canSubscribe: boolean;
  readonly canSignIn: boolean;
  readonly onOpenBilling: () => void;
  readonly onSignIn: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.recharge?.available === true}>
        <Action
          purpose="primary"
          scope="workflow"
          task="play"
          label={t`Watch an ad for 3 more games today`}
          pending={props.recharge?.busy === true}
          pendingLabel={t`Opening ad…`}
          disabled={!props.online || props.recharge?.busy === true}
          run={() => props.recharge?.onWatchAd()}
          dataSet={{ testid: 'usage-watch-ad' }}
        />
      </Show>
      <Show when={props.canSubscribe}>
        <Action
          purpose="alternative"
          scope="workflow"
          task="billing"
          label={t`See Plus plans`}
          run={props.onOpenBilling}
          dataSet={{ testid: 'usage-see-plans' }}
        />
      </Show>
      <Show when={props.canSignIn}>
        <Action
          purpose="primary"
          scope="workflow"
          task="unlock"
          label={t`Sign in`}
          run={props.onSignIn}
          dataSet={{ testid: 'usage-sign-in' }}
        />
      </Show>
    </>
  );
}

function UsageRechargeSection(props: {
  readonly online: boolean;
  readonly recharge: UsageRechargeState | null;
  readonly canSubscribe: boolean;
  readonly canSignIn: boolean;
  readonly onOpenBilling: () => void;
  readonly onSignIn: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const hasActions = (): boolean =>
    props.recharge !== null || props.canSubscribe || props.canSignIn;
  return (
    <Show when={hasActions()}>
      <Collection
        scope="topic"
        title={t`Recharge & plans`}
        summary={t`Add more matched games today or unlock unlimited play`}
      >
        <CollectionContext>
          <Section purpose="document">
            <UsageRechargeAlerts
              online={props.online}
              recharge={props.recharge}
            />
            <UsageRechargeActions
              online={props.online}
              recharge={props.recharge}
              canSubscribe={props.canSubscribe}
              canSignIn={props.canSignIn}
              onOpenBilling={props.onOpenBilling}
              onSignIn={props.onSignIn}
            />
          </Section>
        </CollectionContext>
      </Collection>
    </Show>
  );
}

/**
 * Presentational settings screen showing daily matched-game and rated-puzzle
 * quotas, active hosted space counts, and optional ad-recharge or upgrade actions.
 */
export function UsageScreenView(props: UsageScreenViewProps): JSX.Element {
  return (
    <Page
      purpose="settings"
      route="usage"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans>, href: '/more' },
        { name: <Trans>Usage</Trans> },
      ]}
      dataSet={{ testid: 'usage-screen' }}
    >
      <Show
        when={!props.isLoading}
        fallback={
          <Loading
            scope="page"
            caption={<Trans>Loading usage…</Trans>}
            dataSet={{ testid: 'usage-loading' }}
          />
        }
      >
        <UsageSummarySection
          matchedGames={props.matchedGames}
          onlineGames={props.onlineGames}
          puzzlesPlayed={props.puzzlesPlayed}
          ratedPuzzles={props.ratedPuzzles}
          puzzleHints={props.puzzleHints}
          hostedSpaces={props.hostedSpaces}
        />
        <UsageRechargeSection
          online={props.online}
          recharge={props.recharge}
          canSubscribe={props.canSubscribe}
          canSignIn={props.canSignIn}
          onOpenBilling={props.onOpenBilling}
          onSignIn={props.onSignIn}
        />
      </Show>
    </Page>
  );
}
