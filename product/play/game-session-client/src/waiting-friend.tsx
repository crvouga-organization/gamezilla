import { Trans } from '@platform/lingui-solid-client/macro';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import {
  SessionStatus,
  Status,
} from '@platform/ui-semantic-client/semantic-status';
import { SetupSeatIdentity } from '@product/game-ui-client/game-menu-screen';
import { useSpaceRoomSessionId } from '@product/spaces-client/space-room-context';
import {
  SpaceField,
  useSpaceColumn,
} from '@product/spaces-client/use-space-column';
import { useSpaceHostConnection } from '@product/spaces-client/use-space-host-connection';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, For, Show } from 'solid-js';
import { FramePersonAvatar, FramePersonName } from './game-frame-people';
import type { FrameWaitingPerson } from './game-frame-view-types';
import type { FramePlaceProps } from './game-session-screen-view';
import type { GameSessionScreenModel } from './use-game-session-screen';

export function waitingPeople(facts: {
  readonly host: string | null;
  readonly me: string;
  readonly hostAway: boolean;
  readonly names: ReadonlyMap<string, string>;
}): readonly FrameWaitingPerson[] {
  const { host, me, hostAway, names } = facts;
  const seen = (person: string): FrameWaitingPerson => ({
    person,
    plainName: names.get(person) ?? '',
    host: person === host,
    own: person === me,
    away: person === host && person !== me && hostAway,
  });
  return host === null || host === me ? [seen(me)] : [seen(host), seen(me)];
}

export function useWaitingPeople(
  model: Pick<
    GameSessionScreenModel,
    'current' | 'canCreate' | 'myId' | 'inviteeNames' | 'awaySince'
  >
): Accessor<readonly FrameWaitingPerson[]> {
  const spaceId = useSpaceRoomSessionId();
  const host = useSpaceColumn(() => spaceId() ?? '', SpaceField.hostMemberId);
  const connection = useSpaceHostConnection();
  return createMemo(() => {
    if (model.current() !== null || model.canCreate()) return [];
    const hostId = host.value();
    return waitingPeople({
      host: hostId,
      me: model.myId(),
      hostAway:
        connection() === 'host-offline' ||
        (hostId !== null && model.awaySince(hostId) !== null),
      names: model.inviteeNames(),
    });
  });
}

function WaitingRow(props: {
  readonly waiting: FrameWaitingPerson;
  readonly session: Pick<FramePlaceProps, 'people'>;
}): JSX.Element {
  const role = () => (props.waiting.host ? 'host' : 'you');
  return (
    <Entry
      subject="seat"
      behavior="read"
      identity={
        <FramePersonAvatar
          person={props.waiting.person}
          plainName={props.waiting.plainName}
          purpose="player"
          people={props.session.people}
        />
      }
      title={
        <SetupSeatIdentity
          name={
            <Phrase purpose="name">
              <FramePersonName
                person={props.waiting.person}
                plainName={props.waiting.plainName}
                people={props.session.people}
              />
            </Phrase>
          }
        >
          <Show when={props.waiting.host}>
            <SessionStatus state="host" />
          </Show>
          <Show when={props.waiting.own}>
            <Status
              subject="participant"
              meaning="info"
              label={<Trans>You</Trans>}
            />
          </Show>
        </SetupSeatIdentity>
      }
      description={
        <Show
          when={!props.waiting.away}
          fallback={<Status meaning="warning" label={<Trans>Away</Trans>} />}
        >
          <Show
            when={props.waiting.host}
            fallback={<Trans>Waiting to join</Trans>}
          >
            <Trans>Starts the game</Trans>
          </Show>
        </Show>
      }
      dataSet={{ testid: `game-session-waiting-${role()}` }}
    />
  );
}

export function WaitingForHost(props: {
  readonly session: FramePlaceProps;
}): JSX.Element {
  const people = () => props.session.waiting ?? [];
  return (
    <>
      <Show when={people().length > 0}>
        <Collection
          scope="topic"
          title={<Trans>Players</Trans>}
          dataSet={{ testid: 'game-session-waiting' }}
        >
          <For each={people()} keyed={(each) => each.person}>
            {(waiting) => (
              <WaitingRow waiting={waiting()} session={props.session} />
            )}
          </For>
        </Collection>
      </Show>
      <Alert severity="neutral">
        <Section purpose="workflow">
          <Narrative purpose="body">
            <Trans>Waiting for the host to start a game.</Trans>
          </Narrative>
          <Narrative purpose="metadata">
            <Trans>The seats appear here as soon as they do.</Trans>
          </Narrative>
        </Section>
      </Alert>
      <Show when={props.session.mode === 'vs-human' && props.session.goal}>
        <Section purpose="workflow" testId="game-session-waiting-goal">
          <Narrative purpose="metadata">
            <Trans>How to play</Trans>
          </Narrative>
          <Narrative purpose="body">{props.session.goal}</Narrative>
        </Section>
      </Show>
    </>
  );
}
