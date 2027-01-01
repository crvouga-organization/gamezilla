import { Plural, Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  drawRegion,
  type QueryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import {
  Choice,
  Selection,
} from '@platform/ui-semantic-client/semantic-selection';
import { Failure, Loading } from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { MULTIPLAYER_SETTLED_GAMES } from '@product/game-matchmaking-shared/multiplayer-rating';
import type {
  RatingBoard,
  RatingFilter,
} from '@product/game-matchmaking-shared/profile-match-queries';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createMemo,
  createSignal,
  For,
  Show,
  untrack,
} from 'solid-js';
import { MatchSection } from './profile-match-placeholders';

function Placement(props: { board: RatingBoard }) {
  const self = () => props.board.self;
  const gap = createMemo(() => {
    const rating = self().rating;
    if (rating === null || self().hidden) return null;
    const next = props.board.entries.findLast((row) => row.rating > rating);
    return next ? { name: next.name, points: next.rating - rating } : null;
  });
  return (
    <Narrative purpose="byline" update="event" testId="rating-placement">
      <Show
        when={self().rating !== null}
        fallback={
          <Show
            when={self().games !== null}
            fallback={
              <Trans>
                Provisional · Keep solving rated puzzles to get a place.
              </Trans>
            }
          >
            <Trans>
              Provisional · {self().games} of {MULTIPLAYER_SETTLED_GAMES} rated
              games
            </Trans>
          </Show>
        }
      >
        <Show
          when={self().rank !== null}
          fallback={<Trans>Your rating is {self().rating}</Trans>}
        >
          <Trans>
            You’re #{self().rank} · {self().rating} rating
          </Trans>
        </Show>
        <Show when={gap()}>
          {(next) => (
            <>
              {' · '}
              <Plural
                value={next().points}
                one="# point behind"
                other="# points behind"
              />{' '}
              {next().name}
            </>
          )}
        </Show>
      </Show>
      <Show when={self().hidden}>
        {' · '}
        <Trans>Hidden from public rankings</Trans>
      </Show>
    </Narrative>
  );
}

function BoardScopeNote(props: { friends: boolean }) {
  return (
    <Phrase purpose="metadata">
      <Show
        when={props.friends}
        fallback={
          <Trans>
            Showing the leaders. Players below this group see their rating
            without an exact place.
          </Trans>
        }
      >
        <Trans>
          Showing a selection of friends. Places are within this group.
        </Trans>
      </Show>
    </Phrase>
  );
}

function RatingRows(props: { board: RatingBoard; friends: boolean }) {
  const { t } = useLingui();
  const [more, setMore] = createSignal(false);
  return (
    <Section purpose="sequence">
      <Placement board={props.board} />
      <Show
        when={props.board.entries.length > 0}
        fallback={
          <Phrase purpose="metadata">
            <Trans>No settled ratings to show yet.</Trans>
          </Phrase>
        }
      >
        <Collection scope="sequence">
          <For each={props.board.entries.slice(0, more() ? undefined : 5)}>
            {(row) => (
              <Entry
                behavior="read"
                selected={row.mine}
                current={row.mine}
                identity={
                  <Status
                    meaning={row.rank === 1 ? 'reward' : 'neutral'}
                    label={<Trans>#{row.rank}</Trans>}
                  />
                }
                title={
                  <Show when={!row.mine} fallback={<Trans>You</Trans>}>
                    {row.name}
                  </Show>
                }
                value={<Phrase purpose="value">{row.rating}</Phrase>}
              />
            )}
          </For>
        </Collection>
        <Show when={props.board.entries.length > 5}>
          <Action
            scope="item"
            purpose="alternative"
            label={more() ? t`Show fewer players` : t`Show more players`}
            run={() => setMore((value) => !value)}
          />
        </Show>
      </Show>
      <Show when={props.board.limited}>
        <BoardScopeNote friends={props.friends} />
      </Show>
    </Section>
  );
}

function RatingResults(props: {
  state: QueryRegion<RatingBoard>;
  friends: boolean;
  onRetry: () => void;
}) {
  const unavailable = () => (
    <Failure
      scope="section"
      title={<Trans>Ratings unavailable</Trans>}
      body={<Trans>Reconnect to check the latest standings.</Trans>}
      retry={{ onClick: props.onRetry }}
    />
  );
  return (
    <>
      {drawRegion(props.state, {
        reading: () => <Loading scope="section" />,
        notDownloaded: (sync) =>
          sync === 'downloading' ? <Loading scope="section" /> : unavailable(),
        denied: () => (
          <Phrase purpose="metadata">
            <Trans>This account can’t see ratings right now.</Trans>
          </Phrase>
        ),
        ready: (result) =>
          result.notice ? (
            unavailable()
          ) : (
            <RatingRows board={result.values} friends={props.friends} />
          ),
      })}
    </>
  );
}

function ratingsPending(state: QueryRegion<RatingBoard>) {
  return (
    state.kind === 'reading' ||
    (state.kind === 'not_downloaded' && state.sync === 'downloading')
  );
}

/** Compare ranked players and find your own rating and place. */
export function RatingLeaderboardView(props: {
  options: readonly { value: string; label: JSX.Element }[];
  read: (filter: Accessor<RatingFilter>) => Accessor<QueryRegion<RatingBoard>>;
  onRetry: () => void;
  onPrivacy: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const [pool, choose] = createSignal('');
  const [audience, setAudience] =
    createSignal<RatingFilter['audience']>('friends');
  const filter = createMemo(() => ({
    pool: pool() || props.options[0]?.value || '',
    audience: audience(),
  }));
  const state = untrack(() => props.read(filter));
  return (
    <MatchSection title={<Trans>Rating leaderboard</Trans>}>
      <Choice<RatingFilter['audience']>
        purpose="sort"
        accessibleName={t`Compare with`}
        labelledByHeading
        options={[
          { key: 'friends', label: t`Friends` },
          { key: 'everyone', testid: 'rating-everyone', label: t`Everyone` },
        ]}
        value={audience()}
        change={setAudience}
      />
      <Selection
        purpose="resource"
        accessibleName={t`Choose rating board`}
        question={t`Game and rating`}
        inputDataSet={{ testid: 'rating-pool' }}
        options={props.options.map((option) => ({
          ...option,
          dataSet: { testid: `rating-pool-${option.value}` },
        }))}
        value={filter().pool}
        change={choose}
      />
      <RatingResults
        state={state()}
        friends={audience() === 'friends'}
        onRetry={props.onRetry}
      />
      <Show when={!ratingsPending(state())}>
        <Action
          scope="item"
          purpose="alternative"
          label={t`Stats & leaderboards privacy`}
          run={props.onPrivacy}
        />
      </Show>
    </MatchSection>
  );
}
