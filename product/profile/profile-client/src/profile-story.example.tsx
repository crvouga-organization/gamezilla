import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import {
  Emblem,
  People,
  type PortraitPurpose,
} from '@platform/ui-semantic-client/semantic-identity';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alerts, Subject } from '@platform/ui-semantic-client/semantic-state';
import { RefusedChangeCard } from '@product/app-env-client/refused-change-card';
import { markWritten } from '@product/moderation-shared/user-written';
import { createDefaultAvatarConfig } from '@product/profile-shared/avatar-config';
import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';
import { DeviceAvatar } from './device-avatar';
import type { ProfileIdentity } from './profile-screen-view';

const STORY_PROFILE_ID = '7d3e5c1a-0000-4000-8000-000000000001';

export const STORY_IDENTITY: ProfileIdentity = {
  profileId: STORY_PROFILE_ID,
  username: markWritten('username', 'avery'),
  avatarConfig: null,
  isBot: false,
  joinedAt: '2023-11-02T18:00:00.000Z',
};

export const STORY_FRIENDS: readonly {
  readonly id: string;
  readonly name: string;
}[] = [
  { id: '02', name: 'jordan_plays' },
  { id: '03', name: 'morgan' },
  { id: '10', name: 'priya_k' },
  { id: '04', name: 'robin_42' },
  { id: '11', name: 'theo' },
  { id: '09', name: 'casey' },
  { id: '12', name: 'nadia' },
  { id: '05', name: 'sam' },
  { id: '13', name: 'kai_99' },
  { id: '14', name: 'ellis' },
  { id: '15', name: 'rowan_b' },
].map((friend) => ({
  id: `5a1e0000-0000-4000-8000-0000000000${friend.id}`,
  name: friend.name,
}));

export const STORY_FRIEND_COUNT = STORY_FRIENDS.length;

export function storyFriend(name: string): {
  readonly id: string;
  readonly name: string;
} {
  const found = STORY_FRIENDS.find((friend) => friend.name === name);
  if (found === undefined) throw new Error(`no story friend ${name}`);
  return found;
}

function StoryFace(props: {
  readonly id: string;
  readonly name: string;
  readonly purpose: PortraitPurpose;
}): JSX.Element {
  return (
    <DeviceAvatar
      avatarConfig={createDefaultAvatarConfig(props.id)}
      seedFallback={props.id}
      name={props.name}
      purpose={props.purpose}
    />
  );
}

export function StoryFriendsStats(props: {
  readonly count: number;
}): JSX.Element {
  return (
    <Entry
      behavior="open"
      title="All friends"
      identity={<Subject subject="friends" />}
      description={
        props.count > 0 && (
          <People
            audience="friends"
            people={STORY_FRIENDS.slice(0, Math.min(props.count, 4))}
            member={(friend, purpose) => (
              <StoryFace name={friend.name} id={friend.id} purpose={purpose} />
            )}
          />
        )
      }
      run={() => undefined}
    />
  );
}

export function StoryFriendsCount(props: {
  readonly count: number;
}): JSX.Element {
  return <Phrase purpose="value">{String(props.count)}</Phrase>;
}

export function StoryFriendsActions(): JSX.Element {
  return (
    <Entry
      behavior="open"
      title="Find friends"
      description="Search by username"
      identity={<Subject subject="search" />}
      run={() => undefined}
    />
  );
}

const STORY_ROOMS = [
  {
    spaceId: '5bace000-0000-4000-8000-000000000010',
    title: 'Friday chess',
    caption: 'jordan_plays hosts',
    people: ['jordan_plays', 'robin_42', 'theo'],
  },
  {
    spaceId: '5bace000-0000-4000-8000-000000000011',
    title: 'Quick connect four',
    caption: 'sam hosts',
    people: ['sam', 'priya_k'],
  },
  {
    spaceId: '5bace000-0000-4000-8000-000000000012',
    title: "morgan's space",
    caption: 'morgan hosts',
    people: ['morgan'],
  },
].map((room) => ({ ...room, people: room.people.map(storyFriend) }));

export function StoryFriendsPlaying(): JSX.Element {
  return (
    <Collection scope="topic" title="Playing now">
      <For each={STORY_ROOMS}>
        {(room) => (
          <Entry
            behavior="read"
            identity={
              <Emblem
                subject="space"
                title={room.title}
                spaceId={room.spaceId}
                use="directory"
              />
            }
            title={room.title}
            description={
              <Section purpose="attribute">
                <People
                  audience="active-friends"
                  people={room.people}
                  member={(friend, purpose) => (
                    <StoryFace
                      name={friend.name}
                      id={friend.id}
                      purpose={purpose}
                    />
                  )}
                />
                <Narrative purpose="byline">{room.caption}</Narrative>
              </Section>
            }
            secondaryAction={
              <Action
                scope="turn"
                purpose="alternative"
                label="Join"
                name={`Join ${room.title}`}
                run={() => undefined}
              />
            }
          />
        )}
      </For>
    </Collection>
  );
}

const STORY_STANDINGS = [
  { name: 'jordan_plays', wins: 31 },
  { name: 'priya_k', wins: 22 },
  { name: 'sam', wins: 9 },
].map((standing) => ({ ...standing, friend: storyFriend(standing.name) }));

export function StoryStandings(): JSX.Element {
  return (
    <Collection scope="topic" title="Standings">
      <For each={STORY_STANDINGS}>
        {(standing, place) => (
          <Entry
            behavior="read"
            identity={
              <StoryFace
                name={standing.friend.name}
                id={standing.friend.id}
                purpose="directory"
              />
            }
            title={`#${String(place() + 1)} ${standing.friend.name}`}
            description={`${String(standing.wins)} wins`}
          />
        )}
      </For>
    </Collection>
  );
}

export function StoryRefusedAvatar() {
  return (
    <Alerts scope="page" lifetime="event">
      <RefusedChangeCard
        refusal={{
          mutationId: '3b9f0c2e-0000-4000-8000-000000000001',
          mutationName: 'updateProfileAppearance',
          code: 'FORBIDDEN',
          message: 'Forbidden',
          meta: null,
        }}
        onDismiss={() => undefined}
      />
    </Alerts>
  );
}
