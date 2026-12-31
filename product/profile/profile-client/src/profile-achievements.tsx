import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import {
  drawRegion,
  queryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Empty,
  Failure,
  type StateSubject,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import {
  type AchievementFacts,
  userAchievements,
} from '@product/profile-shared/user-achievements-query';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show } from 'solid-js';

type Achievement = {
  readonly id: string;
  readonly art: StateSubject;
  readonly title: string;
  readonly goal: string;
  readonly earned: boolean;
};

function useParticipation(facts: () => AchievementFacts) {
  const { t } = useLingui();
  return createMemo((): readonly Achievement[] => {
    const f = facts();
    return [
      {
        id: 'finish',
        art: 'tournaments',
        title: t`In the books`,
        goal: t`Finish a game with another player.`,
        earned: f.played.length > 0,
      },
      {
        id: 'together',
        art: 'friends',
        title: t`Better together`,
        goal: t`Finish a game together in a space.`,
        earned: f.inSpaces.length > 0,
      },
      {
        id: 'double',
        art: 'games',
        title: t`Double feature`,
        goal: t`Finish two different games in spaces.`,
        earned: f.inSpaces.length >= 2,
      },
      {
        id: 'chess',
        art: 'books',
        title: t`Opening moves`,
        goal: t`Finish a game of chess.`,
        earned: f.played.includes('chess'),
      },
      {
        id: 'connect-four',
        art: 'puzzle',
        title: t`First drop`,
        goal: t`Finish a game of Connect Four.`,
        earned: f.played.includes('connect-four'),
      },
      {
        id: 'explore',
        art: 'search',
        title: t`Branching out`,
        goal: t`Finish three different games.`,
        earned: f.played.length >= 3,
      },
    ];
  });
}

function useResults(facts: () => AchievementFacts) {
  const { t } = useLingui();
  return createMemo((): readonly Achievement[] => {
    const f = facts();
    return [
      {
        id: 'draw',
        art: 'history',
        title: t`All square`,
        goal: t`Play to a draw.`,
        earned: f.drew,
      },
      {
        id: 'rematch',
        art: 'matchmaking',
        title: t`Another round`,
        goal: t`Finish a rematch in matched play.`,
        earned: f.rematched,
      },
      {
        id: 'win',
        art: 'victory',
        title: t`First win`,
        goal: t`Win a game against another player.`,
        earned: f.won.length > 0,
      },
      {
        id: 'versatile',
        art: 'fire',
        title: t`Two ways to win`,
        goal: t`Win at two different games.`,
        earned: f.won.length >= 2,
      },
      {
        id: 'share',
        art: 'rewards',
        title: t`Shared victory`,
        goal: t`Share a win with another player.`,
        earned: f.sharedWin,
      },
      {
        id: 'improve',
        art: 'stats',
        title: t`Moving up`,
        goal: t`Gain rating points in a rated match.`,
        earned: f.gainedRating,
      },
    ];
  });
}

function AchievementRow(props: { readonly item: Achievement }): JSX.Element {
  const { t } = useLingui();
  return (
    <Entry
      behavior="read"
      title={props.item.title}
      description={props.item.goal}
      identity={
        <Subject
          subject={props.item.earned ? props.item.art : 'locked'}
          use="reward"
        />
      }
      value={
        <Status
          subject="fact"
          meaning={props.item.earned ? 'reward' : 'neutral'}
          label={props.item.earned ? t`Earned` : t`Goal`}
        />
      }
      dataSet={{ testid: `achievement-${props.item.id}` }}
    />
  );
}

export function AchievementList(props: {
  readonly facts: AchievementFacts;
  readonly owner: boolean;
}): JSX.Element {
  const participation = useParticipation(() => props.facts);
  const results = useResults(() => props.facts);
  const all = createMemo(() => [...participation(), ...results()]);
  const earned = createMemo(() => all().filter((item) => item.earned));
  const goals = createMemo(() =>
    props.owner ? all().filter((item) => !item.earned) : []
  );
  const count = () => earned().length;
  const total = () => all().length;
  return (
    <Show
      when={props.owner || count() > 0}
      fallback={
        <Empty
          scope="section"
          subject="tournaments"
          title={<Trans>No achievements yet</Trans>}
          body={
            <Trans>Finish a scored game together to earn a first badge.</Trans>
          }
        />
      }
    >
      <Collection
        scope="topic"
        title={<Trans>Achievements</Trans>}
        summary={
          <Trans>
            {count()} of {total()} earned in scored games with other players
          </Trans>
        }
        dataSet={{ testid: 'profile-achievements' }}
      >
        <For each={[...earned(), ...goals()]}>
          {(item) => <AchievementRow item={item} />}
        </For>
      </Collection>
    </Show>
  );
}

export function ProfileAchievements(props: {
  readonly userId: string;
  readonly owner: boolean;
}): JSX.Element {
  const engine = useSyncEngine();
  const query = createQuery(userAchievements, () => ({ userId: props.userId }));
  const retry = () => engine.refreshQueries();
  const unavailable = (
    state: 'downloading' | 'offline' | 'failed' | 'denied'
  ) => (
    <Empty
      scope="section"
      subject="private"
      title={<Trans>Achievements are private</Trans>}
      read={{
        pending: state === 'downloading',
        failure:
          state === 'offline' || state === 'failed'
            ? {
                title: <Trans>Achievements could not be loaded</Trans>,
                offline: state === 'offline',
                retry,
              }
            : undefined,
      }}
    />
  );
  return (
    <>
      {drawRegion(
        queryRegion(query(), (value) => value),
        {
          reading: () => unavailable('downloading'),
          denied: () => unavailable('denied'),
          notDownloaded: unavailable,
          ready: (state) => (
            <>
              <Show when={state.notice}>
                <Failure read="outdated" scope="section" retry={retry} />
              </Show>
              <AchievementList facts={state.values} owner={props.owner} />
            </>
          ),
        }
      )}
    </>
  );
}
