import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Entry } from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { MatchedParticipant } from '@platform/ui-semantic-client/semantic-profile';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Signal, Status } from '@platform/ui-semantic-client/semantic-status';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
import { markWritten } from '@product/moderation-shared/user-written';
import { DeviceAvatar } from '@product/profile-client/device-avatar';
import {
  parseAvatarConfig,
  serializeDefaultAvatarConfig,
} from '@product/profile-shared/avatar-config';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import type { JSX } from '@solidjs/web';
import { Match, Switch } from 'solid-js';

export function storyResult(
  suffix: string,
  username: string,
  options: { readonly synced?: boolean } = {}
): UserSearchResult {
  const userId = `5a1e0000-0000-4000-8000-0000000000${suffix}`;
  return {
    userId,
    username: markWritten('username', username),
    avatarConfig:
      options.synced === false ? null : serializeDefaultAvatarConfig(userId),
  };
}

type StoryRelation = 'add' | 'friends' | 'requested' | 'incoming';

const STORY_RELATIONS: Readonly<Record<string, StoryRelation>> = {
  jordan: 'incoming',
  jordan_plays: 'friends',
  jordy: 'requested',
};

function StoryRelationPill(props: { readonly username: string }): JSX.Element {
  const relation = (): StoryRelation =>
    STORY_RELATIONS[props.username] ?? 'add';
  return (
    <Switch>
      <Match when={relation() === 'incoming'}>
        <Section purpose="decisions" scope="item">
          <Action
            purpose="primary"
            scope="item"
            label="Accept"
            run={() => undefined}
          />
          <Action
            scope="item"
            purpose="alternative"
            label="Decline"
            run={() => undefined}
          />
        </Section>
      </Match>
      <Match when={relation() === 'friends'}>
        <Section purpose="attribute">
          <Signal event="accepted" />
          <Phrase purpose="outcome" meaning="success">
            Friends
          </Phrase>
        </Section>
      </Match>
      <Match when={relation() === 'requested'}>
        <Action
          scope="item"
          purpose="alternative"
          label="Cancel request"
          run={() => undefined}
        />
      </Match>
      <Match when={relation() === 'add'}>
        <Action
          scope="item"
          purpose="alternative"
          task="invite"
          label="Add friend"
          run={() => undefined}
        />
      </Match>
    </Switch>
  );
}

export function StoryUserRow(props: {
  readonly user: UserSearchResult;
  readonly query: string;
}): JSX.Element {
  const moderation = useModeration();
  const handle = () =>
    usernameText(moderation(), props.user.username, props.user.userId);
  const name = (): string => `@${handle()}`;
  return (
    <Entry
      behavior="open"
      run={() => undefined}
      identity={
        <DeviceAvatar
          avatarConfig={parseAvatarConfig(props.user.avatarConfig)}
          seedFallback={props.user.userId}
          name={handle()}
          purpose="directory"
        />
      }
      title={<MatchedParticipant label={name()} query={props.query} />}
      description={
        <Switch>
          <Match when={STORY_RELATIONS[handle()] === 'requested'}>
            <Status label="Request pending" meaning="info" />
          </Match>
          <Match when={STORY_RELATIONS[handle()] === 'incoming'}>
            <Status label="Asked you" meaning="info" />
          </Match>
        </Switch>
      }
      secondaryAction={<StoryRelationPill username={handle()} />}
    />
  );
}
