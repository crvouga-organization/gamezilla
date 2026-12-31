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
import type { Friend } from '@product/friends-shared/friends-types';
import { Handles } from '@product/test-ids-shared/handles';
import { Entries } from '@product/ui-records-client/listing';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { FriendUserRow } from './friend-user-row';

type FriendsListStatus = 'loading' | 'failed' | 'ready';

export type FriendsListScreenViewProps = {
  readonly status: FriendsListStatus;
  /** Accepted friends, in display order. Shown whenever non-empty. */
  readonly friends: readonly Friend[];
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
  /**
   * Whether the friend is in a live space now. Given, and someone is, the
   * list is two titled groups: "Playing now" (in the order given, which
   * keeps friends in one room together) and "Everyone else".
   */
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
}): JSX.Element {
  return (
    <FriendUserRow
      profile={props.friend}
      onPress={() => props.onOpen()}
      friendsListHandle
      subtitle={props.status}
      trailing={props.trailing}
    />
  );
}

type FriendsListItem =
  | {
      readonly kind: 'heading';
      readonly key: string;
      readonly group: 'playing' | 'others';
      readonly leading: boolean;
    }
  | {
      readonly kind: 'friend';
      readonly key: string;
      readonly friend: Friend;
    };

function pushGroup(
  out: FriendsListItem[],
  group: 'playing' | 'others' | null,
  friends: readonly Friend[]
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
    });
  }
}

function friendsListItems(
  friends: readonly Friend[],
  playing: ((friend: Friend) => boolean) | undefined
): FriendsListItem[] {
  const out: FriendsListItem[] = [];
  if (playing === undefined) {
    pushGroup(out, null, friends);
    return out;
  }
  const now: Friend[] = [];
  const others: Friend[] = [];
  for (const friend of friends) {
    if (playing(friend)) now.push(friend);
    else others.push(friend);
  }
  pushGroup(out, 'playing', now);
  pushGroup(out, now.length === 0 ? null : 'others', others);
  return out;
}

function GroupHeading(props: {
  readonly group: 'playing' | 'others';
  readonly leading: boolean;
}): JSX.Element {
  return (
    <Section
      purpose="groupTitle"
      testId={`friends-group-${props.group}`}
      first={props.leading}
    >
      <Heading purpose="section">
        <Show
          when={props.group === 'playing'}
          fallback={<Trans>Everyone else</Trans>}
        >
          <Trans>Playing now</Trans>
        </Show>
      </Heading>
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
 * `/profile/friends`, presentational: the accepted friends list with Find
 * friends in the header (while anyone plays, "Playing now" with friends in
 * one room side by side, as the container orders them, over "Everyone
 * else"), a desktop column of friend requests (on a phone, an entry
 * to them at the top of the list instead), and its loading,
 * failed, empty and permission-denied states. A list kept from an earlier
 * visit stays up while its refresh fails, under a notice that says so and
 * offers the retry. Data and navigation arrive as props;
 * `FriendsListScreen` wires them to the sync engine.
 */
export function FriendsListScreenView(
  props: FriendsListScreenViewProps
): JSX.Element {
  const headerActions = useFindFriendsAction(props);

  const items = createMemo(() =>
    friendsListItems(props.friends, props.playing)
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
