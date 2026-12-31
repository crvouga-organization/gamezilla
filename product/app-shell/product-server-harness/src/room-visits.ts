import { present } from '@platform/assert-shared/present';
import type { JsonValue } from '@platform/test-runtime-shared/json';
import { SPACE_ROOM_MODULE_NAME } from '@product/app-module-shared/room-schema';
import type { Device } from '@product/command-contents-harness/people';
import type { Answer } from '@product/command-contents-harness/phones';
import { spaceDeviceControlFor } from '@product/spaces-device-shared/space-device-state';
import {
  type SpaceClientPlace,
  spaceDeviceClientId,
  spacePresenceClientId,
} from '@product/spaces-device-shared/space-presence-client-id';
import { apiUrlToRoomAdmissionUrl } from '@product/spaces-shared/space-room-url';
import type { Visitor } from './door';
import { isOpened, named, posts } from './door';
import { freshId } from './recipes';
import { ORIGIN } from './requests';
import type { Stage } from './stage';

export const ROOM_KINDS = {
  space: { module: SPACE_ROOM_MODULE_NAME, named: 'spaceId' },
  match: { module: 'chess-match', named: 'multiplayerGameId' },
} as const;
export type RoomKind = keyof typeof ROOM_KINDS;

export const topicOf = (kind: RoomKind, id: string): string =>
  `${ROOM_KINDS[kind].module}:${id}`;

export const TO_STAY = { upgrade: 'websocket' } as const;

type Knock = {
  readonly topic: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly ticket: string | null;
  readonly clientId: string | null;
};

export const knocksOnce = (
  { device, ask }: Visitor,
  { topic, headers, ticket, clientId }: Knock
): Promise<Answer> => {
  const url = apiUrlToRoomAdmissionUrl({
    apiUrl: ORIGIN,
    topic,
    module: present(topic.split(':')[0], 'the kind of a room'),
    roomTicket: ticket,
    installId: device.id,
    clientId,
  });
  return ask(new Request(url, { headers }));
};

type Issued = { readonly refused: Answer } | { readonly ticket: string | null };

export async function ticketFor(
  visitor: Visitor,
  topic: string
): Promise<Issued> {
  if (visitor.token === null) return { ticket: null };
  const issued = await posts(visitor, '/room/ticket', { topic });
  return isOpened(issued)
    ? { ticket: named(JSON.parse(issued.text), 'ticket') }
    : { refused: issued };
}

const appRunOn = ({ name }: Device): string => freshId(`app run on ${name}`, 0);

type Seat = {
  readonly topic: string;
  readonly identity: string;
  readonly clientId: string;
};

export const seatsOf = ({ place }: Stage, device: Device): readonly Seat[] =>
  [...place.rooms.image().values()]
    .flatMap(({ people }) => people)
    .filter(
      ({ clientId }) => spaceDeviceClientId(clientId) === appRunOn(device)
    );

export async function leave(stage: Stage, seat: Seat): Promise<void> {
  await stage.place.rooms.leave(seat);
}

const isOfKind = ({ topic }: Seat, kind: RoomKind): boolean =>
  topic.startsWith(topicOf(kind, ''));

export async function enter(
  visitor: Visitor,
  { kind, id, place }: Room
): Promise<boolean> {
  const { stage, device } = visitor;
  const topic = topicOf(kind, id);
  const issued = await ticketFor(visitor, topic);
  if ('refused' in issued) return false;
  for (const seat of seatsOf(stage, device))
    if (isOfKind(seat, kind)) await leave(stage, seat);
  const answer = await knocksOnce(visitor, {
    topic,
    headers: TO_STAY,
    ticket: issued.ticket,
    clientId: spacePresenceClientId(appRunOn(device), place),
  });
  return isOpened(answer);
}

type Room = {
  readonly kind: RoomKind;
  readonly id: string;
  readonly place: SpaceClientPlace;
};

export const controlsIn =
  ({ place }: Stage) =>
  (member: string): readonly JsonValue[] =>
    [...place.rooms.image()].flatMap(([topic, { state }]) => {
      const control = topic.startsWith(topicOf('space', ''))
        ? spaceDeviceControlFor(state, member)
        : undefined;
      return control === undefined ? [] : [{ ...control }];
    });
