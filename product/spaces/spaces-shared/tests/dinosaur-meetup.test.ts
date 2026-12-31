import { expect, test } from 'bun:test';
import type { Message } from '@platform/message-shared/message';
import type { RoomActor } from '@platform/room-shared/types';
import {
  AnswerDinosaur,
  DinosaurMoment,
  dinosaurMeetups,
  InviteDinosaur,
  LobbyDinosaur,
  type Meetup,
  playWindow,
  responseWindow,
} from '@product/spaces-device-shared/dinosaur-meetup';
import {
  SpaceDeviceCommand,
  UseSpaceDevice,
} from '../src/space-device-control';
import { room, runtimePorts } from './device-room';

const roster = ['al', 'bob', 'cam'].map((id) => ({ id, clientId: id }));
function session() {
  let now = 1;
  const events: { event: Meetup; audience: readonly string[] | undefined }[] =
    [];
  const relay = dinosaurMeetups({
    timers: runtimePorts().timers,
    clock: { now: () => now },
    broadcast: (msg, audience) => {
      if (DinosaurMoment.is(msg)) events.push({ event: msg.payload, audience });
    },
  });
  relay.presence(roster);
  for (const actor of roster)
    relay.handle(actor.id, LobbyDinosaur({ ready: true }));
  const ask = (from = 'al', to = 'bob') =>
    relay.handle(from, InviteDinosaur({ to, activity: 'wave' }));
  const answer = (
    id: string,
    accept = true,
    request = events[0]?.event.request ?? 'missing'
  ) => relay.handle(id, AnswerDinosaur({ accept, request }));
  return {
    events,
    relay,
    ask,
    answer,
    advance(ms: number) {
      now += ms;
    },
  };
}
test('only the invited player can start a moment, then observers see the same pair and activity once', () => {
  const s = session();
  s.ask('al', 'al');
  s.ask('ghost');

  expect(s.events).toEqual([]);
  s.ask();
  s.ask('bob', 'cam');
  expect(s.events).toHaveLength(1);
  expect(s.events[0]?.audience).toEqual(['al', 'bob']);
  s.answer('cam');
  s.answer('al');
  s.answer('bob', true, 'unknown');
  expect(s.events).toHaveLength(1);
  s.answer('bob');
  s.answer('bob');
  expect(s.events).toHaveLength(2);
  expect(s.events[1]?.audience).toEqual(['al', 'bob', 'cam']);
  expect(s.events[1]?.event).toEqual({
    from: 'al',
    to: 'bob',
    activity: 'wave',
    request: s.events[0]?.event.request ?? 'missing',
    phase: 'playing',
    turn: 1,
    repeat: 0,
  });
  s.advance(playWindow);
  s.ask('cam');
  expect(s.events).toHaveLength(3);
});
test('declines are private and sender cooldown applies', () => {
  const s = session();
  s.ask();
  s.answer('bob', false);
  s.ask();
  expect(s.events).toHaveLength(2);
  expect(s.events[1]?.event.phase).toBe('declined');
  expect(s.events[1]?.audience).toEqual(['al', 'bob']);
  s.advance(responseWindow);
  s.ask();
  expect(s.events).toHaveLength(3);
});
test('expired requests and reconnects never replay or accept stale replies', () => {
  const s = session();
  s.ask();
  s.advance(responseWindow);
  s.answer('bob');
  expect(s.events).toHaveLength(1);
  s.ask();
  s.relay.presence(roster.slice(1));
  s.relay.presence(roster);
  s.relay.handle('al', LobbyDinosaur({ ready: true }));
  s.answer('bob', true, s.events[1]?.event.request);
  expect(s.events).toHaveLength(3);
  expect(s.events[2]?.event.phase).toBe('ended');
  s.advance(playWindow);
  s.ask();
  expect(s.events).toHaveLength(4);
});
test('rejects unrecognized activities and identity in user messages', () => {
  const invite = InviteDinosaur({ to: 'bob', activity: 'dance' });
  expect(
    InviteDinosaur.is({
      ...invite,
      payload: { ...invite.payload, from: 'cam' },
    })
  ).toBe(false);
  expect(
    InviteDinosaur.is({ ...invite, payload: { to: 'bob', activity: 'speak' } })
  ).toBe(false);
});

test('busy and muted friends receive no further prompts', () => {
  const s = session();
  s.ask();
  s.ask('cam');
  expect(s.events[1]?.audience).toEqual(['cam']);
  expect(s.events[1]?.event.phase).toBe('declined');
  s.answer('bob');
  s.advance(playWindow);
  s.relay.handle('bob', LobbyDinosaur({ ready: false }));
  s.ask();
  expect(s.events.at(-1)?.audience).toEqual(['al']);
  expect(s.events.at(-1)?.event.phase).toBe('declined');
});

test('muted observers receive neither an accepted interaction nor its ending', () => {
  const s = session();
  s.relay.handle('cam', LobbyDinosaur({ ready: false }));
  s.ask();
  s.answer('bob');
  expect(s.events.at(-1)?.audience).toEqual(['al', 'bob']);
  s.relay.handle('bob', LobbyDinosaur({ ready: false }));
  expect(s.events.at(-1)?.event.phase).toBe('ended');
  expect(s.events.at(-1)?.audience).toEqual(['al']);
});
test('close repetitions wind down and the same pair recovers after a break', () => {
  const s = session();
  for (const repeat of [0, 1, 2, 3, 3, 0]) {
    s.ask();
    expect(s.events.at(-1)?.event.repeat).toBe(repeat);
    s.answer('bob', true, s.events.at(-1)?.event.request);
    s.advance(s.events.length === 10 ? 40000 : playWindow);
  }
});

const phone = { id: 'alice', clientId: 'first' };
const mirror = { id: 'alice', clientId: 'second' };
const friend = { id: 'bob', clientId: 'third' };

function meetupRuntime() {
  const r = room();
  r.presence([phone, mirror, friend]);
  const published: Meetup[] = [];
  const runtime = r.module.live?.start({
    ...runtimePorts(),
    broadcast(msg) {
      if (DinosaurMoment.is(msg)) published.push(msg.payload);
    },
    commitCommand: async () => {
      throw new Error('Unexpected persistent event');
    },
  });
  if (!runtime) throw new Error('Missing space runtime');
  runtime.stateChanged(r.state);
  runtime.presenceChanged?.([phone, mirror, friend]);
  const send = (actor: RoomActor, payload: Message) =>
    runtime.receiveSignal(
      {
        id: 'signal:meet',
        ts: 100,
        clientId: actor.clientId,
        payload: SpaceDeviceCommand({
          clientId: actor.clientId,
          token: r.control(actor.id)?.token ?? '',
          command: payload,
        }),
      },
      actor.id,
      actor
    );
  for (const actor of [phone, friend])
    expect(send(actor, LobbyDinosaur({ ready: true }))).toBeNull();
  return { r, runtime, send, published };
}

test('a lobby without a game delivers invitations from the controlling device and never commits them', () => {
  const { send, published } = meetupRuntime();
  const wave = InviteDinosaur({ to: 'bob', activity: 'wave' });
  expect(send(mirror, wave)).not.toBeNull();
  expect(published).toEqual([]);
  expect(send(phone, wave)).toBeNull();
  expect(published[0]?.from).toBe('alice');
  expect(
    send(
      friend,
      AnswerDinosaur({ request: published[0]?.request ?? '', accept: true })
    )
  ).toBeNull();
  expect(published[1]?.phase).toBe('playing');
});

test('taking control ends an open invitation and the new device must enter the lobby itself', () => {
  const { r, runtime, send, published } = meetupRuntime();
  const wave = InviteDinosaur({ to: phone.id, activity: 'wave' });
  expect(send(friend, wave)).toBeNull();
  const request = published[0]?.request ?? '';
  const transfer = UseSpaceDevice({
    clientId: mirror.clientId,
    expectedToken: r.control()?.token ?? null,
  });
  expect(r.post(transfer, mirror.id, mirror.clientId).ok).toBe(true);
  runtime.stateChanged(r.state);
  expect(published.at(-1)?.phase).toBe('ended');
  const accept = AnswerDinosaur({ request, accept: true });
  expect(send(mirror, accept)).toBeNull();
  const reply = InviteDinosaur({ to: friend.id, activity: 'dance' });
  expect(send(mirror, reply)).toBeNull();
  expect(published).toHaveLength(2);
  expect(send(mirror, LobbyDinosaur({ ready: true }))).toBeNull();
  expect(send(mirror, accept)).toBeNull();
  expect(published).toHaveLength(2);
  expect(send(mirror, reply)).toBeNull();
  expect(published[2]?.phase).toBe('asked');
  runtime.dispose();
});
