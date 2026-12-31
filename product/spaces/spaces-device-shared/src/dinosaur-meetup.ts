import {
  createMessageNamespace,
  isPlainRecord,
  type Message,
} from '@platform/message-shared/message';
import { type LobbyPorts, lobbyAttendance } from './dinosaur-lobby';

const dinosaur = createMessageNamespace('dinosaur-meetup');
export const activities = ['wave', 'dance', 'play', 'celebrate'] as const;
export type MeetupAction = (typeof activities)[number];
type Request = { to: string; activity: MeetupAction };
type Reply = { request: string; accept: boolean };
export type Meetup = Request & {
  from: string;
  request: string;
  phase: 'asked' | 'declined' | 'playing' | 'ambient' | 'ended';
  turn: number;
  repeat: number;
};
export const responseWindow = 12000;
export const playWindow = 4800;
export const ambientWindow = 6900;
export const LobbyDinosaur = dinosaur(
  'available',
  (value): value is { ready: boolean } =>
    isPlainRecord(value) &&
    typeof value['ready'] === 'boolean' &&
    Object.keys(value).length === 1
);

const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256;
const activity = (value: unknown): value is MeetupAction =>
  activities.some((action) => value === action);
export const InviteDinosaur = dinosaur(
  'invite',
  (value): value is Request =>
    isPlainRecord(value) &&
    id(value['to']) &&
    activity(value['activity']) &&
    Object.keys(value).length === 2
);
export const AnswerDinosaur = dinosaur(
  'answer',
  (value): value is Reply =>
    isPlainRecord(value) &&
    id(value['request']) &&
    typeof value['accept'] === 'boolean' &&
    Object.keys(value).length === 2
);
export const DinosaurMoment = dinosaur(
  'moment',
  (value): value is Meetup =>
    isPlainRecord(value) &&
    id(value['request']) &&
    id(value['from']) &&
    id(value['to']) &&
    activity(value['activity']) &&
    Number.isSafeInteger(value['turn']) &&
    Number.isSafeInteger(value['repeat']) &&
    ['ambient', 'ended', 'asked', 'declined', 'playing'].some(
      (phase) => value['phase'] === phase
    )
);

type Pending = { invite: Meetup; until: number };
function occupied(pending: Map<string, Pending>, from: string) {
  for (const { invite } of pending.values()) {
    if (invite.from === from || invite.to === from) return true;
  }
  return false;
}
function rememberPair(ports: LobbyPorts) {
  const last = new Map<string, { friend: string; at: number; count: number }>();
  return {
    forget: (id: string) => last.delete(id),
    count(from: string, to: string) {
      const now = ports.clock.now();
      const previous = last.get(from);
      const count =
        previous?.friend === to && now - previous.at < 35000
          ? Math.min(3, previous.count + 1)
          : 0;
      last.set(from, { friend: to, at: now, count });
      last.set(to, { friend: from, at: now, count });
      return count;
    },
  };
}
function rhythms(ports: LobbyPorts, pending: Map<string, Pending>) {
  let encounter: Pending | undefined;
  const repetition = rememberPair(ports);
  function end(event: Meetup) {
    const audience =
      event.phase === 'asked' ? [event.from, event.to] : lobby.audience();
    ports.broadcast(DinosaurMoment({ ...event, phase: 'ended' }), audience);
  }
  function visit(pair: { from: string; to: string }, turn: number) {
    const now = ports.clock.now();
    for (const { until } of pending.values()) if (until > now) return;
    const invite: Meetup = {
      ...pair,
      turn,
      repeat: repetition.count(pair.from, pair.to),
      activity: 'wave',
      phase: 'ambient',
      request: 'idle-' + turn,
    };
    encounter = { invite, until: now + ambientWindow };
    ports.broadcast(DinosaurMoment(invite), lobby.audience());
  }
  function leave(id: string) {
    repetition.forget(id);
    const now = ports.clock.now();
    if (
      encounter &&
      [encounter.invite.from, encounter.invite.to].includes(id)
    ) {
      if (encounter.until > now) end(encounter.invite);
      encounter = undefined;
    }
    for (const [key, { invite, until }] of pending) {
      if (invite.from === id || invite.to === id) {
        pending.delete(key);
        if (until > now) end(invite);
      }
    }
  }
  const lobby = lobbyAttendance(ports, visit, leave);
  return {
    lobby,
    interrupt() {
      if (encounter && encounter.until > ports.clock.now())
        end(encounter.invite);
      encounter = undefined;
      lobby.pause();
    },
    count: repetition.count,
  };
}
function invitations(
  ports: LobbyPorts,
  pending: Map<string, Pending>,
  rhythm: ReturnType<typeof rhythms>
) {
  const cooldown = new Map<string, number>();
  let serial = 0;
  function invite(from: string, { to, activity }: Request) {
    const now = ports.clock.now();
    for (const [id, until] of cooldown) if (until <= now) cooldown.delete(id);
    if (from === to || cooldown.has(from) || occupied(pending, from)) return;
    serial += 1;
    const request = 'meet-' + now + '-' + serial;
    const event: Meetup = {
      from,
      to,
      activity,
      request,
      turn: serial,
      repeat: 0,
      phase: 'asked',
    };
    cooldown.set(from, now + playWindow);
    if (!rhythm.lobby.has(to) || occupied(pending, to)) {
      ports.broadcast(DinosaurMoment({ ...event, phase: 'declined' }), [from]);
      return;
    }
    rhythm.interrupt();
    event.repeat = rhythm.count(from, to);
    pending.set(request, { invite: event, until: now + responseWindow });
    ports.broadcast(DinosaurMoment(event), [from, to]);
  }
  function reply(from: string, { request, accept }: Reply) {
    const pair = pending.get(request);
    if (!pair || pair.invite.to !== from || pair.invite.phase !== 'asked')
      return;
    const answer: Meetup = {
      ...pair.invite,
      phase: accept ? 'playing' : 'declined',
    };
    if (accept)
      pending.set(request, {
        invite: answer,
        until: ports.clock.now() + playWindow,
      });
    else pending.delete(request);
    ports.broadcast(
      DinosaurMoment(answer),
      accept ? rhythm.lobby.audience() : [answer.from, answer.to]
    );
  }

  return { invite, reply };
}
export function dinosaurMeetups(ports: LobbyPorts) {
  const pending = new Map<string, Pending>();
  const rhythm = rhythms(ports, pending);
  const { invite, reply } = invitations(ports, pending, rhythm);
  const lobby = rhythm.lobby;
  return {
    presence: lobby.presence,
    controlsChanged: lobby.controlsChanged,
    dispose: lobby.dispose,
    handle(from: string, message: Message, device?: string) {
      if (DinosaurMoment.is(message)) return true;
      if (LobbyDinosaur.is(message)) {
        lobby.set(from, message.payload.ready, device);
        return true;
      }
      if (!InviteDinosaur.is(message) && !AnswerDinosaur.is(message))
        return false;
      const now = ports.clock.now();
      for (const [key, { until }] of pending)
        if (until <= now) pending.delete(key);
      if (!lobby.has(from, device)) return true;
      if (InviteDinosaur.is(message)) invite(from, message.payload);
      else reply(from, message.payload);
      return true;
    },
  };
}
