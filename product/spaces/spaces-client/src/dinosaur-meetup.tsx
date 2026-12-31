import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useScreenActive } from '@platform/solid-context-client/screen-activity';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { DinosaurPet } from '@platform/ui-semantic-client/semantic-portrait';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { NEUTRAL_DINOSAUR } from '@product/permissions-shared/dinosaur';
import type { SpacePerson } from '@product/space-ui-client/visit';
import {
  AnswerDinosaur,
  activities,
  ambientWindow,
  DinosaurMoment,
  InviteDinosaur,
  LobbyDinosaur,
  type Meetup,
  type MeetupAction,
  playWindow,
  responseWindow,
} from '@product/spaces-device-shared/dinosaur-meetup';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For, Show, untrack } from 'solid-js';
import { useSpaceOpenRoomEntry } from './space-open-rooms-store';
import { useSpaceInControl } from './space-room-context';
import { useSpaceScreenChrome } from './space-screen-chrome';
import { useSpaceRoomStatus } from './use-space-room-selector';

type Connection = {
  send: (
    event:
      | ReturnType<typeof LobbyDinosaur>
      | ReturnType<typeof InviteDinosaur>
      | ReturnType<typeof AnswerDinosaur>
  ) => void;
  listen: (receive: (event: Meetup) => void) => () => void;
};
type Lobby = {
  people: readonly SpacePerson[];
  connection: Connection | null;
  controls: boolean;
};
function useAvailability(p: Lobby, ready: () => boolean) {
  const active = useScreenActive();
  const connection = createMemo(() => (active() ? p.connection : null));
  const available = createMemo(() =>
    p.controls && ready() ? connection() : null
  );
  createSteadyEffect(available, (client) => {
    if (!client) return;
    client.send(LobbyDinosaur({ ready: true }));
    return () => {
      if (untrack(() => p.controls))
        client.send(LobbyDinosaur({ ready: false }));
    };
  });
  return connection;
}
function keepPersonalMoment(
  previous: Meetup | undefined,
  event: Meetup,
  mine: string | undefined
) {
  if (!previous || event.from === mine || event.to === mine) return false;
  return previous.from === mine || previous.to === mine;
}
function useInvitation(p: Lobby) {
  const timers = useTimers();
  const [moment, receive] = createSignal<Meetup>();
  const [muted, mute] = createSignal(false);
  const me = createMemo(() =>
    p.people.find(
      (person) => person.you && !person.muted && person.status !== 'away'
    )
  );
  const connection = useAvailability(p, () => !muted() && !!me());
  const answer = (event: Meetup, accept: boolean) => {
    if (p.controls)
      connection()?.send(AnswerDinosaur({ request: event.request, accept }));
  };
  createSteadyEffect(
    () => (muted() ? null : connection()),
    (client) => {
      receive(undefined);
      if (!client) return;
      return client.listen((event) => {
        if (muted()) return;
        if (event.phase === 'ended') {
          if (moment()?.request === event.request) receive(undefined);
          return;
        }
        if (event.phase === 'ambient' && moment()) return;
        if (keepPersonalMoment(moment(), event, me()?.id)) return;
        receive(event);
      });
    }
  );
  createSteadyEffect(moment, (event) => {
    if (!event) return;
    const wait =
      event.phase === 'ambient'
        ? ambientWindow
        : event.phase === 'asked'
          ? responseWindow
          : playWindow;
    const handle = timers.setTimeout(() => receive(undefined), wait);
    return () => timers.clearTimeout(handle);
  });
  return { moment, receive, muted, mute, answer, me, connection };
}
function partnerDuringGreeting(
  event: Meetup | undefined,
  id: string | undefined
) {
  if (event?.phase !== 'ambient') return;
  if (event.from === id) return event.to;
  if (event.to === id) return event.from;
  return;
}
function useMeetup(p: Lobby) {
  const { moment, receive, muted, mute, answer, me, connection } =
    useInvitation(p);
  const [choice, pick] = createSignal<string>();

  const others = createMemo(() =>
    p.people.filter(
      (p) => p.kind === 'person' && !p.you && !p.muted && p.status !== 'away'
    )
  );
  const selected = () => {
    const id = choice() ?? partnerDuringGreeting(moment(), me()?.id);
    return others().find((person) => person.id === id) ?? others()[0];
  };
  const find = (id: string) =>
    p.people.find((p) => p.id === id && !p.muted && p.status !== 'away');
  const current = () => {
    const event = moment();
    if (!event || !find(event.from) || !find(event.to)) return;
    return event;
  };
  createSteadyEffect(
    () => !!moment() && !current(),
    (gone) => {
      if (gone) receive(undefined);
    }
  );
  return {
    me,
    others,
    selected,
    pick(id: string) {
      if (current()?.phase === 'ambient') receive(undefined);
      pick(id);
    },
    controls: () => p.controls,
    event: current,
    find,
    muted,
    connected: () => !!connection(),
    invite(activity: MeetupAction) {
      const friend = selected();
      if (p.controls && friend)
        connection()?.send(InviteDinosaur({ activity, to: friend.id }));
    },
    reply(accept: boolean) {
      const event = current();
      if (event) answer(event, accept);
    },
    toggle() {
      const event = current();
      if (event?.phase === 'asked' && event.to === me()?.id)
        answer(event, false);
      receive(undefined);
      mute(!muted());
    },
  };
}
type Meeting = ReturnType<typeof useMeetup>;
function useActivityNames() {
  const { t } = useLingui();
  return {
    wave: () => t`Wave`,
    play: () => t`Play`,
    dance: () => t`Dance`,
    celebrate: () => t`Cheer`,
  };
}
function Ask(props: { meeting: Meeting }): JSX.Element {
  const { t } = useLingui();
  const names = useActivityNames();
  return (
    <>
      <Show when={props.meeting.others().length > 1}>
        <Choice
          purpose="preference"
          accessibleName={t`Choose a dinosaur`}
          value={props.meeting.selected()?.id ?? ''}
          options={props.meeting
            .others()
            .map((p) => ({ key: p.id, label: p.name }))}
          change={(id) => props.meeting.pick(id)}
        />
      </Show>
      <Section purpose="identity">
        <For each={activities}>
          {(action) => (
            <Action
              purpose="support"
              label={names[action]()}
              run={() => props.meeting.invite(action)}
              dataSet={{ testid: 'pet-ask-' + action }}
            />
          )}
        </For>
      </Section>
    </>
  );
}
function MeetupActions(props: { meeting: Meeting }): JSX.Element {
  const { t } = useLingui();
  const names = useActivityNames();
  return (
    <Show
      when={
        props.meeting.event()?.phase !== 'ambient'
          ? props.meeting.event()
          : undefined
      }
      fallback={
        <Show when={props.meeting.controls()}>
          <Ask meeting={props.meeting} />
        </Show>
      }
    >
      {(moment) => (
        <>
          <Narrative purpose="annotation">
            {moment().phase === 'declined'
              ? t`Maybe later`
              : names[moment().activity]()}
          </Narrative>
          <Show when={moment().phase === 'asked' && props.meeting.controls()}>
            <Show
              when={moment().to === props.meeting.me()?.id}
              fallback={
                <Narrative purpose="annotation">
                  <Trans>Waiting for an answer…</Trans>
                </Narrative>
              }
            >
              <Section purpose="identity">
                <Action
                  purpose="alternative"
                  label={t`Join in`}
                  run={() => props.meeting.reply(true)}
                  dataSet={{ testid: 'pet-accept' }}
                />
                <Action
                  purpose="support"
                  label={t`Decline`}
                  run={() => props.meeting.reply(false)}
                  dataSet={{ testid: 'pet-decline' }}
                />
              </Section>
            </Show>
          </Show>
        </>
      )}
    </Show>
  );
}
function Pair(props: {
  left: SpacePerson;
  right: SpacePerson;
  event: Meetup | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const name = () => t`${props.left.name} and ${props.right.name}`;
  const action = () =>
    props.event?.phase === 'playing' ? props.event.activity : 'idle';
  return (
    <>
      <DinosaurPet
        compact
        testId="space-dinosaur-pair"
        accessibleName={name()}
        look={props.left.dinosaur ?? NEUTRAL_DINOSAUR}
        partner={props.right.dinosaur ?? NEUTRAL_DINOSAUR}
        performance={{
          action: action(),
          encounter:
            props.event?.phase === 'ended' ? undefined : props.event?.phase,
          turn: props.event?.turn ?? 0,
          repeat: props.event?.repeat ?? 0,
        }}
      />
      <Narrative purpose="annotation">{name()}</Narrative>
    </>
  );
}

/**
 * Shows two players’ dinosaurs together in a shared space. Players can
 * invite each other to play, respond to an invitation or mute interactions.
 */
export function DinosaurLobby(props: Lobby): JSX.Element {
  const m = useMeetup(props);
  const { t } = useLingui();
  const left = () => {
    const event = m.event();
    return event ? m.find(event.from) : m.me();
  };
  const right = () => {
    const event = m.event();
    return event ? m.find(event.to) : m.selected();
  };
  return (
    <Show when={m.connected() && m.me() && m.others().length > 0}>
      <Section purpose="preference">
        <Show when={!m.muted()}>
          <Show when={left()}>
            {(a) => (
              <Show when={right()}>
                {(b) => <Pair left={a()} right={b()} event={m.event()} />}
              </Show>
            )}
          </Show>
          <MeetupActions meeting={m} />
        </Show>
        <Action
          purpose="support"
          label={
            m.muted()
              ? t`Show dinosaur interactions`
              : t`Mute dinosaur interactions`
          }
          run={m.toggle}
          dataSet={{ testid: 'pet-mute' }}
        />
      </Section>
    </Show>
  );
}

export function SpaceDinosaurMeetup(props: { active: boolean }): JSX.Element {
  const chrome = useSpaceScreenChrome();
  const entry = useSpaceOpenRoomEntry(() => chrome.spaceId);
  const status = useSpaceRoomStatus();
  const controls = useSpaceInControl(() => chrome.spaceId);
  const room = createMemo(() => {
    if (!props.active) return null;
    const { isConnected, isSynced, hasRoster } = status();
    return isConnected && isSynced && hasRoster ? entry()?.room : null;
  });
  const connection = createMemo<Connection | null>(() => {
    const client = room();
    if (!client) return null;
    return {
      send: (event) => client.live.send(event),
      listen: (receive) => client.live.on(DinosaurMoment, receive),
    };
  });
  return (
    <DinosaurLobby
      connection={connection()}
      people={chrome.people}
      controls={controls()}
    />
  );
}
