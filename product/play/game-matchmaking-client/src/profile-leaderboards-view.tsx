import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import { Section, Task } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import type { RatingFilter } from '@product/game-matchmaking-shared/profile-match-queries';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';

type Metric = 'wins' | 'rating';

function createFilters() {
  return {
    game: createSignal(''),
    speed: createSignal(''),
    pool: createSignal(''),
    audience: createSignal<RatingFilter['audience']>('friends'),
  };
}

const Filters = createContext<ReturnType<typeof createFilters> | null>(null);

export function useLeaderboardFilters() {
  return useContext(Filters);
}

/** The active ranking owns its query. Only the filters survive a switch. */
export function ProfileLeaderboardsView(props: {
  readonly hasRatings: boolean;
  readonly wins: JSX.Element;
  readonly rating: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  const [metric, choose] = createSignal<Metric>('wins');
  const filters = createFilters();
  return (
    <Task>
      <Heading purpose="section">
        <Show when={props.hasRatings} fallback={<Trans>Match wins</Trans>}>
          <Trans>Leaderboard</Trans>
        </Show>
      </Heading>
      <Show when={props.hasRatings}>
        <Choice<Metric>
          purpose="sort"
          accessibleName={t`Rank by`}
          labelledByHeading
          options={[
            { key: 'wins', label: t`Match wins`, testid: 'leaderboard-wins' },
            { key: 'rating', label: t`Rating`, testid: 'leaderboard-rating' },
          ]}
          value={metric()}
          change={choose}
        />
      </Show>
      <Filters value={filters}>
        <Show
          when={props.hasRatings && metric() === 'rating'}
          fallback={props.wins}
        >
          {props.rating}
        </Show>
      </Filters>
    </Task>
  );
}

/** Standalone boards supply their own title, including on a visitor’s profile. */
export function LeaderboardPanel(props: {
  readonly metric: Metric;
  readonly children: JSX.Element;
}): JSX.Element {
  const shared = useLeaderboardFilters();
  return (
    <Section
      purpose="collection"
      testId={
        props.metric === 'wins'
          ? 'profile-match-leaderboard'
          : 'rating-leaderboard'
      }
    >
      <Show when={!shared}>
        <Heading purpose="section">
          <Show
            when={props.metric === 'wins'}
            fallback={<Trans>Rating leaderboard</Trans>}
          >
            <Trans>Match wins</Trans>
          </Show>
        </Heading>
      </Show>
      {props.children}
    </Section>
  );
}
