import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Heading } from '@platform/ui-semantic-client/semantic-content';
import type { PageAction } from '@platform/ui-semantic-client/semantic-page';
import { Directory } from '@platform/ui-semantic-client/semantic-page';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import {
  Empty,
  Failure,
  Restriction,
} from '@platform/ui-semantic-client/semantic-state';
import type { RecentPlay } from '@product/friends-shared/friend-activity-query';
import type { Friend } from '@product/friends-shared/friends-types';
import { Handles } from '@product/test-ids-shared/handles';
import { Entries } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { RecentPlayCaption } from './friend-activity';
import { FriendRequestVisit } from './friend-request-visit';
import { FriendUserRow } from './friend-user-row';
import { type InviteFriend, PlayWithFriendView } from './play-with-friend';
import { usePersonLabel } from './use-person-label';

type FriendsListStatus = 'loading' | 'failed' | 'ready';

export type FriendsListScreenViewProps = {
  readonly status: FriendsListStatus;
  /** Accepted friends, in display order. Shown whenever non-empty. */
  readonly friends: readonly Friend[];
  /** Most recent first. A live room always takes precedence. */
  readonly recent?: readonly RecentPlay[] | undefined;
  readonly onPlay?: InviteFriend | undefined;
  /** Set when the person may not use friends; replaces the whole list. */
  readonly denial?: DenialView | undefined;
  /** Inline notice for a refused friend change, above the list. */
  readonly suggestions?: JSX.Element;
  readonly notice?: JSX.Element;
  /** What the friend is doing, under their name (the room they host or are in). */
  readonly friendStatus?: ((friend: Friend) => JSX.Element) | undefined;
  /**
   * The row's one control, such as Join for their live space. A row without
   * one ends in a chevron instead.
   */
  readonly friendTrailing?: ((friend: Friend) => JSX.Element) | undefined;
  /** Live friends keep their room order, ahead of recent activity. */
  readonly playing?: ((friend: Friend) => boolean) | undefined;
  /**
   * Desktop context beside the list, such as the friend requests waiting
   * on an answer: never a second copy of a row's own control (Join is on
   * the friend's row). A phone shows the list alone, so nothing here may be
   * the only way to reach something.
   */
  readonly aside?: JSX.Element | undefined;
  /**
   * The phone's way to what the desktop column holds, at the top of the
   * list: an entry to the friend requests waiting. A desktop never shows
   * it, so the requests are never listed twice.
   */
  readonly requests?: JSX.Element | undefined;
  readonly onOpenFriend: (friend: Friend) => void;
  readonly onFindFriends: () => void;
  readonly onRetry: () => Promise<unknown>;
};

const BREADCRUMBS = () => [
  { name: <Trans>Profile</Trans>, href: '/profile' },
  { name: <Trans>Friends</Trans> },
];

function NoFriendsListed(
  props: Pick<
    FriendsListScreenViewProps,
    'status' | 'onFindFriends' | 'onRetry'
  >
): JSX.Element {
  const { t } = useLingui();
  return (
    <Empty
      scope="page"
      read={{
        pending: props.status === 'loading',
        failure:
          props.status === 'failed'
            ? {
                title: <Trans>Your friends could not be loaded</Trans>,
                retry: () => props.onRetry(),
                dataSet: { testid: 'friends-load-error' },
              }
            : undefined,
      }}
      subject="friends"
      title={<Trans>No friends yet</Trans>}
      body={
        <Trans>Search for people by username to send a friend request.</Trans>
      }
      action={{ label: t`Find friends`, onClick: () => props.onFindFriends() }}
      dataSet={{ testid: Handles.friendsEmpty }}
    />
  );
}

function FriendsListRow(props: {
  readonly friend: Friend;
  readonly status: JSX.Element | undefined;
  readonly trailing: JSX.Element | undefined;
  readonly onOpen: () => void;
  readonly recent: RecentPlay | undefined;
  readonly onPlay: InviteFriend | undefined;
}): JSX.Element {
  const label = usePersonLabel();
  const trailing = () => {
    const invite = props.onPlay;
    if (!props.recent?.canInvite || !invite) return props.trailing;
    return (
      <PlayWithFriendView
        rowId={props.friend.userId}
        name={label(props.friend)}
        play={(allow) =>
          invite(props.friend.userId, label(props.friend), allow)
        }
      />
    );
  };
  return (
    <FriendUserRow
      profile={props.friend}
      onPress={() => props.onOpen()}
      friendsListHandle
      subtitle={
        props.recent ? <RecentPlayCaption item={props.recent} /> : props.status
      }
      trailing={trailing()}
    />
  );
}

type Group = 'playing' | 'recent' | 'others';

type FriendsListItem =
  | {
      readonly kind: 'heading';
      readonly key: string;
      readonly group: Group;
      readonly leading: boolean;
    }
  | {
      readonly kind: 'friend';
      readonly key: string;
      readonly friend: Friend;
      readonly recent?: RecentPlay | undefined;
    };

function pushGroup(
  out: FriendsListItem[],
  group: Group | null,
  friends: readonly Friend[],
  recent?: ReadonlyMap<string, RecentPlay>
): void {
  if (friends.length === 0) return;
  if (group !== null) {
    out.push({
      kind: 'heading',
      key: `group:${group}`,
      group,
      leading: out.length === 0,
    });
  }
  for (const friend of friends) {
    out.push({
      kind: 'friend',
      key: friend.userId,
      friend,
      recent: recent?.get(friend.userId),
    });
  }
}

function friendsListItems(
  friends: readonly Friend[],
  playing: FriendsListScreenViewProps['playing'],
  activity: readonly RecentPlay[]
): FriendsListItem[] {
  const out: FriendsListItem[] = [];
  const now: Friend[] = [];
  const resting = new Map<string, Friend>();
  for (const friend of friends) {
    if (playing?.(friend)) now.push(friend);
    else resting.set(friend.userId, friend);
  }
  const recent = new Map<string, RecentPlay>();
  const players: Friend[] = [];
  for (const item of activity) {
    const friend = resting.get(item.userId);
    if (!friend) continue;
    resting.delete(item.userId);
    recent.set(item.userId, item);
    players.push(friend);
  }
  pushGroup(out, 'playing', now);
  pushGroup(out, 'recent', players, recent);
  pushGroup(out, out.length === 0 ? null : 'others', [...resting.values()]);
  return out;
}

function GroupHeading(props: {
  readonly group: Group;
  readonly leading: boolean;
}): JSX.Element {
  const { t } = useLingui();
  const title: Record<Group, () => string> = {
    playing: () => t`Playing now`,
    recent: () => t`Recent activity`,
    others: () => t`Everyone else`,
  };
  return (
    <Section
      purpose="groupTitle"
      testId={`friends-group-${props.group}`}
      first={props.leading}
    >
      <Heading purpose="section">{title[props.group]()}</Heading>
    </Section>
  );
}

function useFindFriendsAction(
  props: Pick<FriendsListScreenViewProps, 'friends' | 'onFindFriends'>
) {
  const { t } = useLingui();
  return createMemo((): readonly PageAction[] =>
    props.friends.length > 0
      ? [
          {
            task: 'find-friends',
            label: t`Find friends`,
            run: () => props.onFindFriends(),
          },
        ]
      : []
  );
}

function renderFriendsListItem(
  props: FriendsListScreenViewProps,
  item: FriendsListItem
): JSX.Element {
  return (
    <Show
      when={item.kind === 'friend' ? item.friend : undefined}
      keyed
      fallback={
        <Show when={item.kind === 'heading' ? item : undefined}>
          {(heading) => (
            <GroupHeading group={heading().group} leading={heading().leading} />
          )}
        </Show>
      }
    >
      {(friend) => (
        <FriendsListRow
          friend={friend}
          recent={item.kind === 'friend' ? item.recent : undefined}
          onPlay={props.onPlay}
          status={props.friendStatus?.(friend)}
          trailing={props.friendTrailing?.(friend)}
          onOpen={() => props.onOpenFriend(friend)}
        />
      )}
    </Show>
  );
}

function DeniedFriendsScreen(props: { denial: DenialView }): JSX.Element {
  return (
    <Directory route="friends-permission-gate" trail={BREADCRUMBS()}>
      <Restriction denial={props.denial} />
    </Directory>
  );
}

/**
 * Friends appear once, in a live room, in recent activity or in the
 * remaining directory. A phone links to requests above the list and a
 * wider screen shows them beside it. A failed refresh keeps the list
 * under a notice with a retry.
 * `FriendsListScreen` wires them to the sync engine.
 */
export function FriendsListScreenView(
  props: FriendsListScreenViewProps
): JSX.Element {
  return (
    <FriendRequestVisit>
      <FriendsDirectory
        status={props.status}
        friends={props.friends}
        recent={props.recent}
        onPlay={props.onPlay}
        denial={props.denial}
        suggestions={props.suggestions}
        notice={props.notice}
        friendStatus={props.friendStatus}
        friendTrailing={props.friendTrailing}
        playing={props.playing}
        aside={props.aside}
        requests={props.requests}
        onOpenFriend={props.onOpenFriend}
        onFindFriends={props.onFindFriends}
        onRetry={props.onRetry}
      />
    </FriendRequestVisit>
  );
}

function FriendsDirectory(props: FriendsListScreenViewProps): JSX.Element {
  const headerActions = useFindFriendsAction(props);

  const items = createMemo(() =>
    friendsListItems(props.friends, props.playing, props.recent ?? [])
  );
  return (
    <Show
      when={props.denial}
      fallback={
        <Directory
          route="friends-list"
          trail={BREADCRUMBS()}
          actions={headerActions()}
          actionsMayChange
          context={props.aside}
          tools={
            <>
              {props.notice}
              <Show when={props.status === 'failed' && items().length > 0}>
                <Failure
                  read="outdated"
                  scope="section"
                  retry={() => props.onRetry()}
                  dataSet={{ testid: 'friends-stale' }}
                />
              </Show>
            </>
          }
          pendingRequests={props.requests}
        >
          <Show
            when={items().length > 0}
            fallback={
              <NoFriendsListed
                status={props.status}
                onFindFriends={props.onFindFriends}
                onRetry={props.onRetry}
              />
            }
          >
            <Entries
              purpose="friends"
              items={items()}
              identify={(item) => item.key}
              isRecord={(item) => item.kind === 'friend'}
              describe={(item) => renderFriendsListItem(props, item)}
            />
          </Show>
          <Show when={props.status === 'ready'}>{props.suggestions}</Show>
        </Directory>
      }
    >
      {(denial) => <DeniedFriendsScreen denial={denial()} />}
    </Show>
  );
}
