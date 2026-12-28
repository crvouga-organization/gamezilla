import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
  EntryOperation,
} from '@platform/ui-semantic-client/semantic-collection';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Emblem, People } from '@platform/ui-semantic-client/semantic-identity';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import type { FriendProfile } from '@product/friends-shared/friends-types';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameLabel } from '@product/moderation-shared/display';
import {
  type FriendLiveSpaceAction,
  FriendLiveSpaceJoinView,
  FriendLiveSpaceStatusView,
} from '@product/spaces-client/friend-live-space';
import { openSpaceDetail } from '@product/spaces-client/space-routes';
import { useLiveSpaceTitles } from '@product/spaces-client/use-live-space-titles';
import { useLiveSpacesByPerson } from '@product/spaces-client/use-live-spaces-by-person';
import { useOpenSpaceSessionIds } from '@product/spaces-client/use-open-space-session-ids';

import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show } from 'solid-js';
import { FriendProfileAvatar } from './friend-profile-avatar';

const ROOMS_SHOWN = 3;

type RoomFriend = {
  readonly friend: FriendProfile;
  readonly hosting: boolean;
};

export type PlayingRoom = {
  readonly spaceId: string;
  readonly title: string | null;
  readonly friends: readonly RoomFriend[];
  readonly action: FriendLiveSpaceAction;
  readonly onJoin: () => void;
};

function useNames(
  friends: () => readonly RoomFriend[],
  withAt: boolean
): () => readonly string[] {
  const moderation = useModeration();
  return () =>
    friends().map((entry) =>
      usernameLabel(moderation(), entry.friend.username, entry.friend.userId, {
        withAt,
      })
    );
}

function useRoomTitle(room: () => PlayingRoom): () => string {
  const { t } = useLingui();
  const names = useNames(() => room().friends, false);
  return () => {
    const own = room().title;
    if (own !== null) return own;
    const host = room().friends[0]?.hosting === true ? names()[0] : undefined;
    return host === undefined ? t`A space` : t`${host}’s space`;
  };
}

function useRoomCaption(room: () => PlayingRoom): () => string {
  const { t } = useLingui();
  const names = useNames(() => room().friends, false);
  return () => {
    const all = names();
    if (room().friends[0]?.hosting !== true) return all.join(', ');
    const host = all[0] ?? '';
    return t`${host} hosts`;
  };
}

function RoomCaption(props: { readonly room: PlayingRoom }): JSX.Element {
  const names = useNames(() => props.room.friends, true);
  const caption = useRoomCaption(() => props.room);
  return (
    <Section purpose="attribute">
      <People
        audience="active-friends"
        people={props.room.friends}
        member={(entry, purpose, index) => (
          <FriendProfileAvatar
            profile={entry.friend}
            name={names()[index()] ?? ''}
            purpose={purpose}
          />
        )}
      />
      <Narrative purpose="summary">{caption()}</Narrative>
    </Section>
  );
}

function PlayingRoomRow(props: {
  readonly room: PlayingRoom;
  readonly repeatedTitle: boolean;
}): JSX.Element {
  const title = useRoomTitle(() => props.room);
  const names = useNames(() => props.room.friends, true);
  const target = () => {
    const unnamed =
      props.room.title === null && !props.room.friends[0]?.hosting;
    const friend = (unnamed || props.repeatedTitle) && names()[0];
    return friend ? { friend } : { room: title() };
  };
  return (
    <Entry
      behavior="read"
      identity={
        <Emblem
          subject="space"
          title={title()}
          spaceId={props.room.spaceId}
          use="directory"
        />
      }
      title={title()}
      description={<RoomCaption room={props.room} />}
      secondaryAction={
        <FriendLiveSpaceJoinView
          action={props.room.action}
          target={target()}
          onPress={() => props.room.onJoin()}
        />
      }
    />
  );
}

/** Each friend gets their own action, even when they share a room. */
export function FriendRoomJoinView(props: {
  readonly friend: FriendProfile;
  readonly room: PlayingRoom | undefined;
}): JSX.Element {
  const moderation = useModeration();
  const label = () =>
    usernameLabel(moderation(), props.friend.username, props.friend.userId);
  return (
    <Show when={props.room} fallback={<EntryOperation operation="visit" />}>
      {(room) => (
        <FriendLiveSpaceJoinView
          action={room().action}
          target={{ friend: label() }}
          onPress={room().onJoin}
          hostAccountId={props.friend.userId}
        />
      )}
    </Show>
  );
}

/**
 * "Playing now" by room, on the person's own profile: each live space
 * friends are in (the first few), by its tile and name, who of them is
 * there, and one Join for the room — so two friends in one room never
 * offer two ways into it. Nothing at all while nobody is playing, so the
 * profile never shows an empty panel.
 */
export function FriendsPlayingNowView(props: {
  readonly rooms: readonly PlayingRoom[];
}): JSX.Element {
  const shown = createMemo(() => props.rooms.slice(0, ROOMS_SHOWN));
  const repeatedTitle = (room: PlayingRoom) =>
    room.title !== null &&
    shown().some((other) => other !== room && other.title === room.title);
  return (
    <Show when={props.rooms.length > 0}>
      <Collection scope="topic" title={<Trans>Playing now</Trans>}>
        <For each={shown()}>
          {(room) => (
            <PlayingRoomRow room={room} repeatedTitle={repeatedTitle(room)} />
          )}
        </For>
      </Collection>
    </Show>
  );
}

/**
 * What a friend is doing, under their name in the friends list: the
 * room's tile, then the online dot and the words ("Hosting Friday chess",
 * "In morgan's space"), so the same room reads the same on every row. A
 * long room name ends in an ellipsis before the row's Join.
 */
export function FriendRoomStatusView(props: {
  readonly room: PlayingRoom;
  readonly hosting: boolean;
}): JSX.Element {
  const title = useRoomTitle(() => props.room);
  return (
    <Section purpose="attribute">
      <Emblem
        subject="space"
        title={title()}
        spaceId={props.room.spaceId}
        use="presence"
      />
      <Section purpose="name">
        <FriendLiveSpaceStatusView
          hosting={props.hosting}
          title={props.room.title}
        />
      </Section>
    </Section>
  );
}

export type FriendInRoom = {
  readonly room: PlayingRoom;
  readonly spaceId: string;
  readonly hosting: boolean;
};

export function roomsByFriend(
  rooms: readonly PlayingRoom[]
): ReadonlyMap<string, FriendInRoom> {
  const byFriend = new Map<string, FriendInRoom>();
  for (const room of rooms) {
    for (const entry of room.friends) {
      byFriend.set(entry.friend.userId, {
        room,
        spaceId: room.spaceId,
        hosting: entry.hosting,
      });
    }
  }
  return byFriend;
}

export function liveFriendsFirst<T extends { readonly userId: string }>(
  friends: readonly T[],
  live: ReadonlyMap<
    string,
    { readonly hosting: boolean; readonly spaceId: string }
  >
): T[] {
  const rooms = new Map<string, T[]>();
  const offline: T[] = [];
  for (const hosting of [true, false]) {
    for (const friend of friends) {
      const space = live.get(friend.userId);
      if (space === undefined && !hosting) offline.push(friend);
      if (space === undefined || space.hosting !== hosting) continue;
      const group = rooms.get(space.spaceId) ?? [];
      group.push(friend);
      rooms.set(space.spaceId, group);
    }
  }
  return flattenRooms(rooms, offline);
}

function flattenRooms<T>(
  rooms: ReadonlyMap<string, readonly T[]>,
  offline: readonly T[]
): T[] {
  const ordered: T[] = [];
  for (const group of rooms.values()) {
    for (const friend of group) ordered.push(friend);
  }
  for (const friend of offline) ordered.push(friend);
  return ordered;
}

export function usePlayingRooms(
  friends: Accessor<readonly FriendProfile[]>
): Accessor<readonly PlayingRoom[]> {
  const router = useRouter();
  const live = useLiveSpacesByPerson();
  const liveTitles = useLiveSpaceTitles();
  const open = useOpenSpaceSessionIds();
  return createMemo(() => {
    if (live.isLoading() || liveTitles.isLoading() || open.isLoading())
      return [];
    const rooms = new Map<string, RoomFriend[]>();
    const byPerson = live.byPerson();
    const openIds = new Set(open.spaceIds());
    for (const friend of liveFriendsFirst(friends(), byPerson)) {
      const space = byPerson.get(friend.userId);
      if (space === undefined) continue;
      const entries = rooms.get(space.spaceId) ?? [];
      entries.push({ friend, hosting: space.hosting });
      rooms.set(space.spaceId, entries);
    }
    return [...rooms.entries()].map(
      ([spaceId, entries]): PlayingRoom => ({
        spaceId,
        title: liveTitles.titles().get(spaceId) ?? null,
        friends: entries,
        action: openIds.has(spaceId) ? 'open' : 'join',
        onJoin: () => openSpaceDetail(router, spaceId),
      })
    );
  });
}
