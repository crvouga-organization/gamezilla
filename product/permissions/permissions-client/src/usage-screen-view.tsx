import { useClock } from '@platform/clock-client/solid';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { Loading } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

export type UsageQuotaRow = {
  readonly remaining: number | null;
  readonly limit: number | null;
  readonly resetsAtMs?: number | undefined;
};

type UsageHostedSpacesRow = {
  readonly active: number;
  readonly limit: number | null;
};

export type UsageScreenViewProps = {
  readonly isLoading: boolean;
  readonly matchedGames: UsageQuotaRow;
  readonly onlineGames: UsageQuotaRow;
  readonly puzzlesPlayed: UsageQuotaRow;
  readonly ratedPuzzles: UsageQuotaRow;
  readonly puzzleHints: UsageQuotaRow;
  readonly hostedSpaces: UsageHostedSpacesRow;
};

function QuotaStatus(props: { readonly row: UsageQuotaRow }): JSX.Element {
  const { t } = useLingui();
  return (
    <Show
      when={props.row.limit !== null}
      fallback={
        <Status meaning="neutral" subject="fact" label={t`Unlimited`} />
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
        <Status meaning="neutral" subject="fact" label={t`Unlimited`} />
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

const DAY_MS = 86_400_000;

function useDailyReset() {
  const { t, i18n } = useLingui();
  const clock = useClock();
  return (rows: readonly UsageQuotaRow[]) => {
    const limited = rows.filter((row) => row.limit !== null);
    if (limited.length === 0) return undefined;
    const at = limited[0]?.resetsAtMs;
    const now = clock.now();
    if (
      at === undefined ||
      at % DAY_MS !== 0 ||
      at <= now ||
      at > now + DAY_MS ||
      limited.some((row) => row.resetsAtMs !== at)
    )
      return t`Resets at midnight UTC`;
    const local = i18n().date(new Date(at), {
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
    });
    return t`Resets ${local} local time (midnight UTC)`;
  };
}

function UsageSummarySection(props: {
  readonly matchedGames: UsageQuotaRow;
  readonly onlineGames: UsageQuotaRow;
  readonly puzzlesPlayed: UsageQuotaRow;
  readonly ratedPuzzles: UsageQuotaRow;
  readonly puzzleHints: UsageQuotaRow;
}): JSX.Element {
  const { t } = useLingui();
  const dailyReset = useDailyReset();
  return (
    <Collection
      scope="topic"
      title={t`Daily usage`}
      summary={dailyReset([
        props.matchedGames,
        props.onlineGames,
        props.puzzlesPlayed,
        props.ratedPuzzles,
        props.puzzleHints,
      ])}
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

/**
 * Shows remaining daily allowances and the number of spaces currently hosted.
 * While the account data loads, hide the counts. A null limit means unlimited.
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
      </Show>
    </Page>
  );
}
