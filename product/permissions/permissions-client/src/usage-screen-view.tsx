import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert, Loading } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type UsageQuotaRow = {
  readonly remaining: number | null;
  readonly limit: number | null;
};

type UsageHostedSpacesRow = {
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
        label={t`${props.row.remaining ?? 0} / ${props.row.limit ?? 0} left`}
      />
    </Show>
  );
}

function HostedSpacesStatus(props: {
  readonly row: UsageHostedSpacesRow;
}): JSX.Element {
  const { t } = useLingui();
  const unavailable = () => props.row.limit === 0 && props.row.active === 0;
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
          !unavailable() && props.row.active >= (props.row.limit ?? 0)
            ? 'warning'
            : 'neutral'
        }
        subject="fact"
        label={
          unavailable()
            ? t`Not available`
            : t`${props.row.active} / ${props.row.limit ?? 0} active`
        }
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
  readonly row: UsageQuotaRow;
  readonly testid: string;
}): JSX.Element {
  return (
    <Entry
      behavior="read"
      topic={props.topic}
      title={props.title}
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
          ? t`${props.row.active} active`
          : t`Active at the same time`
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
}): JSX.Element {
  const { t } = useLingui();
  const hasDailyLimit = () =>
    [
      props.matchedGames,
      props.onlineGames,
      props.puzzlesPlayed,
      props.ratedPuzzles,
      props.puzzleHints,
    ].some((row) => row.limit !== null);
  return (
    <Collection
      scope="topic"
      title={t`Daily usage`}
      summary={hasDailyLimit() ? t`Resets at midnight UTC` : undefined}
    >
      <QuotaUsageEntry
        topic="gameChoices"
        title={t`Matched games`}
        row={props.matchedGames}
        testid="usage-matched-games"
      />
      <QuotaUsageEntry
        topic="connected"
        title={t`Online games`}
        row={props.onlineGames}
        testid="usage-online-games"
      />
      <QuotaUsageEntry
        topic="puzzleCatalog"
        title={t`Puzzles played`}
        row={props.puzzlesPlayed}
        testid="usage-puzzles-played"
      />
      <QuotaUsageEntry
        topic="ratedPlay"
        title={t`Rated puzzles`}
        row={props.ratedPuzzles}
        testid="usage-rated-puzzles"
      />
      <QuotaUsageEntry
        topic="viewSettings"
        title={t`Puzzle hints`}
        row={props.puzzleHints}
        testid="usage-puzzle-hints"
      />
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
  const recharge = () =>
    props.recharge !== null &&
    (!props.online || props.recharge.available || props.recharge.failed);
  const title = () => {
    if (recharge())
      return props.canSubscribe ? t`Recharge & plans` : t`Recharge`;
    return props.canSubscribe ? t`Plus plans` : t`Your account`;
  };
  return (
    <Show when={recharge() || props.canSubscribe || props.canSignIn}>
      <Collection
        scope="topic"
        title={title()}
        summary={
          recharge() && props.canSubscribe
            ? t`Add more matched games today or unlock unlimited play`
            : undefined
        }
      >
        <Section purpose="configuration">
          <Section purpose="actions">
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
        </Section>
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
        />
        <Collection scope="topic" title={<Trans>Spaces</Trans>}>
          <HostedSpacesUsageEntry row={props.hostedSpaces} />
        </Collection>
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
