import type {
  Command,
  Reply,
} from '@libs/command-server-harness-ts/command-server';
import type { ServerWithRooms } from '@libs/command-server-harness-ts/server-with-rooms';
import {
  matchRoomGame,
  matchRoomTopic,
  SubmitMatchMove,
} from '@libs/game-matchmaking-shared-ts/match-room';
import { matchRoomAdmits } from '@libs/permissions-shared-ts/space-roles';
import { present } from '@pkgs/assert-root-shared-ts/present';
import type { Ask, MatchLedger, Wish } from './ledger';
import type { MatchServices } from './parts';
import type { Device } from './people';
import { DEVICES } from './people';

export type RequestTrouble =
  | { readonly kind: 'request is lost' }
  | { readonly kind: 'answer is lost' }
  | { readonly kind: 'request is late'; readonly ms: number }
  | { readonly kind: 'request arrives again'; readonly ms: number }
  | { readonly kind: 'connection breaks after the answer' };

export type Devices = {
  readonly command: (
    device: Device,
    name: string,
    args: Readonly<Record<string, unknown>>,
    wish: Wish
  ) => void;
  readonly moveInRoom: (
    device: Device,
    move: {
      readonly game: string;
      readonly version: number;
      readonly action: string;
    }
  ) => void;
  readonly expect: (device: Device, trouble: RequestTrouble) => void;
  readonly expected: (device: Device) => RequestTrouble['kind'] | null;
  readonly isOnline: (device: Device) => boolean;
  readonly disconnect: (device: Device) => void;
  readonly reconnect: (device: Device) => void;
  readonly calm: () => void;
};

type Line = {
  readonly device: Device;
  online: boolean;
  trouble: RequestTrouble | null;
  tail: Promise<void>;
  seq: number;
  back: (() => void)[];
};

type Ports = Pick<
  ServerWithRooms<MatchServices>,
  'session' | 'travel' | 'background' | 'db' | 'server' | 'rooms' | 'parts'
> & { readonly ledger: MatchLedger };

const MOST_ATTEMPTS = 40;
const FIRST_PAUSE_MS = 1_000;
const LONGEST_PAUSE_MS = 30_000;
const LOST: Reply = { kind: 'failed', error: 'the connection was lost' };
const NOT_ADMITTED: Reply & { readonly kind: 'refused' } = {
  kind: 'refused',
  code: 'NOT_ADMITTED',
  message: 'not in a match space',
};

function pauseBefore(attempt: number): number {
  return Math.min(LONGEST_PAUSE_MS, FIRST_PAUSE_MS * 2 ** (attempt - 1));
}

function connected(line: Line): Promise<void> {
  if (line.online) return Promise.resolve();
  return new Promise((resolve) => {
    line.back.push(resolve);
  });
}

type Sending = {
  readonly id: string;
  readonly arrive: () => Promise<Reply>;
};

async function arriveAgain(
  { ledger, travel }: Ports,
  { id, arrive }: Sending,
  ms: number
): Promise<void> {
  await travel.wait(ms);
  const reply = await arrive();
  if (reply.kind !== 'failed' && reply !== NOT_ADMITTED)
    ledger.answered(id, reply);
}

async function attempt(
  ports: Ports,
  line: Line,
  sending: Sending
): Promise<Reply> {
  const { travel, background } = ports;
  const { trouble } = line;
  line.trouble = null;
  require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + 'ATT '+sending.id+' '+JSON.stringify(trouble));
  await travel.turn();
  require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + 'TURNED '+sending.id);  if (trouble?.kind === 'request is lost') return LOST;
  if (trouble?.kind === 'request is late') await travel.wait(trouble.ms);
  if (trouble?.kind === 'request arrives again')
    background.start(arriveAgain(ports, sending, trouble.ms));
  const reply = await sending.arrive();
  await travel.turn();
  if (!line.online || trouble?.kind === 'answer is lost') return LOST;
  if (trouble?.kind === 'connection breaks after the answer')
    line.online = false;
  return reply;
}

async function untilAnswered(
  ports: Ports,
  line: Line,
  sending: Sending
): Promise<Reply | null> {
  for (let count = 0; count < MOST_ATTEMPTS; count += 1) {
    require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + 'TRY '+sending.id+' '+count+' online='+line.online+' now='+ports.session.ports.clock.now());
    if (count > 0) await ports.travel.wait(pauseBefore(count));
    await connected(line);
    require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + 'CONNECTED '+sending.id+' '+count);    const reply = await attempt(ports, line, sending); require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + ['ATTEMPT', sending.id, count, JSON.stringify(reply)].join(' '));
    if (reply.kind === 'failed') continue;
    ports.ledger.answered(sending.id, reply);
    return reply;
  }
  return null;
}

function replyIn(frame: unknown, id: string): Reply | null {
  if (typeof frame !== 'object' || frame === null) return null;
  if (!('commandId' in frame) || frame.commandId !== id) return null;
  if (!('error' in frame)) return { kind: 'applied' };
  const { error } = frame;
  const has = (key: string): string =>
    String(
      typeof error === 'object' && error !== null
        ? (Reflect.get(error, key) ?? '')
        : ''
    );
  return {
    kind: 'refused',
    code: has('code') || has('type'),
    message: has('reason'),
  };
}

async function arriveInRoom(
  { db, parts, rooms, session }: Ports,
  { device }: Line,
  move: {
    readonly id: string;
    readonly topic: string;
    readonly payload: unknown;
  }
): Promise<Reply> {
  const { id, topic, payload } = move;
  require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + ['ARRIVE', id, Date.now()].join(' '));
  const { person } = device;
  const { clock, createId } = session.ports;
  const grants = await parts.rights({
    db,
    topic,
    actor: { memberId: person, deviceId: device.id, accountId: person },
    nowMs: clock.now(),
  });
  if (!matchRoomAdmits(grants)) { require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + ['NOTADMITTED', JSON.stringify(grants)].join(' ')); return NOT_ADMITTED; }
  const room = await rooms.enter(topic);
  const replies: Reply[] = [];
  const peer = room.attach({
    id: `${device.id}:${createId()}`,
    actor: { id: person, clientId: device.id },
    grants,
    send: (frame) => {
      const reply = replyIn(frame, id);
      require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + 'FRAME ' + JSON.stringify(frame)); if (reply !== null) replies.push(reply);
    },
  });
  await peer.receive({ v: 1, kind: 'command', id, ts: clock.now(), payload });
  peer.close();
  return replies[0] ?? { kind: 'failed', error: 'the room does not answer' };
}

function openLines(): ReadonlyMap<string, Line> {
  return new Map(
    DEVICES.map((device) => [
      device.id,
      {
        device,
        online: true,
        trouble: null,
        tail: Promise.resolve(),
        seq: 0,
        back: [],
      },
    ])
  );
}

function inTurn(
  { background }: Ports,
  line: Line,
  work: () => Promise<void>
): void {
  line.tail = line.tail.then(work);
  background.start(line.tail);
}

type Asker = (
  device: Device,
  command: string,
  wish: Wish,
  prefix: string
) => Ask;

function asker({ ledger, session }: Ports): Asker {
  const { clock } = session.ports;
  const counted = { asks: 0 };
  return ({ person }, command, wish, prefix) => {
    counted.asks += 1;
    const id = `${prefix}-${String(counted.asks)}`;
    const asked = { id, request: id, command, person, wish, atMs: clock.now() };
    ledger.asked(asked);
    return asked;
  };
}

type LineOf = (device: Device) => Line;

function commanding(
  ports: Ports,
  lineOf: LineOf,
  ask: Asker
): Devices['command'] {
  const { server } = ports;
  return (device, name, args, wish) => {
    const line = lineOf(device);
    if (!line.online) return;
    const { id, request, atMs } = ask(device, name, wish, 'command');
    line.seq += 1;
    const sent: Command = {
      id,
      name,
      args: wish.kind === 'dismiss' ? args : { requestId: request, ...args },
      person: device.person,
      device: device.id,
      seq: line.seq,
      atMs,
    };
    inTurn(ports, line, async () => {
      const arrive = (): Promise<Reply> => server.post(sent);
      await untilAnswered(ports, line, { id, arrive });
    });
  };
}

function recordingTheEnd(
  { rooms }: Ports,
  command: Devices['command']
): (device: Device, game: string) => void {
  return (device, game) => {
    const shown = matchRoomGame(rooms.stateOf(matchRoomTopic(game)) ?? {});
    if (shown === null || shown.outcome === 'ongoing') return;
    const wish: Wish = { kind: 'play', game, deed: { kind: 'sync' } };
    command(device, 'synchronizeLiveMatch', { gameId: game }, wish);
  };
}

function movingInRoom(
  ports: Ports,
  lineOf: LineOf,
  {
    ask,
    command,
  }: { readonly ask: Asker; readonly command: Devices['command'] }
): Devices['moveInRoom'] {
  const recordTheEnd = recordingTheEnd(ports, command);
  return (device, { game, version, action }) => {
    const line = lineOf(device);
    if (!line.online) return;
    const wish: Wish = {
      kind: 'play',
      game,
      deed: { kind: 'move', version, action },
    };
    const { id } = ask(device, 'move in the room', wish, 'frame');
    const topic = matchRoomTopic(game);
    const payload = SubmitMatchMove({
      gameId: game,
      revision: version,
      uci: action,
    });
    inTurn(ports, line, async () => {
      const arrive = (): Promise<Reply> =>
        arriveInRoom(ports, line, { id, topic, payload });
      const reply = await untilAnswered(ports, line, { id, arrive });
      if (reply?.kind === 'applied') recordTheEnd(device, game);
    });
  };
}

export function createDevices(ports: Ports): Devices {
  const lines = openLines();
  const lineOf: LineOf = ({ id }) => present(lines.get(id), id);
  const ask = asker(ports);
  const command = commanding(ports, lineOf, ask);
  return {
    command,
    moveInRoom: movingInRoom(ports, lineOf, { ask, command }),
    expect: (device, trouble) => {
      lineOf(device).trouble = trouble;
    },
    expected: (device) => lineOf(device).trouble?.kind ?? null,
    isOnline: (device) => lineOf(device).online,
    disconnect: (device) => {
      lineOf(device).online = false;
    },
    reconnect: (device) => {
      const line = lineOf(device);
      line.online = true;
      require('node:fs').appendFileSync('/var/tmp/dbg.log', '\n' + 'RECONNECT '+device.id+' waiting='+line.back.length);      for (const resolve of line.back.splice(0)) resolve();
    },
    calm: () => {
      for (const line of lines.values()) line.trouble = null;
    },
  };
}
