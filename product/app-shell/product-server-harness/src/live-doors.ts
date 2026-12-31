import { UPGRADE_HEADER } from '@platform/device-model-harness/live-hub';
import {
  doorbellTopic,
  doorbellUrl,
} from '@product/app-module-shared/doorbell';
import { userTopic } from '@product/app-module-shared/sync';
import { isOver } from '@product/command-contents-harness/acquaintances';
import {
  type Row,
  rowsOf,
  type Table,
} from '@product/command-contents-harness/database';
import { NOBODY } from '@product/command-contents-harness/people';
import type { Answer } from '@product/command-contents-harness/phones';
import { roomTopic } from '@product/spaces-shared/space-room-topic';
import * as z from 'zod';
import type { Door, Finding, Visitor } from './door';
import { findingOf, isOpened, named } from './door';
import { ORIGIN } from './requests';
import type { RoomKind } from './room-visits';
import {
  knocksOnce,
  ROOM_KINDS,
  TO_STAY,
  ticketFor,
  topicOf,
} from './room-visits';

type Coming = Readonly<Record<string, string>>;

const SPACE_ID = ROOM_KINDS.space.named;

function runningSpacesOf({ stage, device }: Visitor): {
  readonly running: Table;
  readonly own: ReadonlySet<string>;
} {
  const { database } = stage.place;
  const isOwn = (id: unknown): boolean => id === device.member;
  const seats = [...rowsOf(database, 'spaces_users').values()]
    .filter((seat) => isOwn(seat['user_id']) && seat['deleted_at'] === null)
    .map((seat) => String(seat['space_id']));
  const running = [...rowsOf(database, 'spaces')].filter(
    ([, space]) => !isOver(space)
  );
  const own = running.filter(
    ([id, space]) =>
      seats.includes(id) ||
      isOwn(space['host_member_id']) ||
      isOwn(space['host_account_id'])
  );
  return {
    running: new Map(running),
    own: new Set(own.map(([id]) => id)),
  };
}

async function atTheRoom(
  visitor: Visitor,
  topic: string,
  headers: Coming
): Promise<Finding> {
  const issued = await ticketFor(visitor, topic);
  if ('refused' in issued) return findingOf(visitor, issued.refused);
  const { ticket } = issued;
  const knock = { topic, headers, ticket, clientId: null };
  const finding = findingOf(visitor, await knocksOnce(visitor, knock));
  if (ticket === null || finding.status !== 'ok') return finding;
  const isTakenAgain = isOpened(await knocksOnce(visitor, knock));
  return isTakenAgain ? { ...finding, wrong: 'a ticket works twice' } : finding;
}

const roomDoor = (kind: RoomKind, coming: Coming): Door => ({
  schema: z.strictObject({ [ROOM_KINDS[kind].named]: z.string().min(1) }),
  isPersonal: true,
  mayNoteIn: ['auth_consumed_room_tickets', 'auth_issued_room_tickets'],
  knock: (visitor, params) =>
    atTheRoom(
      visitor,
      topicOf(kind, named(params, ROOM_KINDS[kind].named)),
      coming
    ),
});

function blockedByEitherSide({ stage, device }: Visitor, space: Row): boolean {
  const { database } = stage.place;
  const hosts = [space['host_member_id'], space['host_account_id']];
  return [...rowsOf(database, 'friends_blocks').values()].some(
    (block) =>
      block['deleted_at'] === null &&
      ((block['blocker_id'] === device.member &&
        hosts.includes(block['blocked_id'])) ||
        (block['blocked_id'] === device.member &&
          hosts.includes(block['blocker_id'])))
  );
}

function wrongAtASpace(
  visitor: Visitor,
  { status }: Finding,
  spaceId: string
): string | undefined {
  const { running, own } = runningSpacesOf(visitor);
  const space = running.get(spaceId);
  if (space === undefined)
    return status === 'ok'
      ? 'the space is over and still lets somebody in'
      : undefined;
  if (blockedByEitherSide(visitor, space))
    return status === 'ok'
      ? 'a block between the visitor and the host did not prevent entry'
      : undefined;
  return status === 'denied' && own.has(spaceId)
    ? 'somebody who takes part in the running space is not let in'
    : undefined;
}

function spaceDoor(coming: Coming): Door {
  const door = roomDoor('space', coming);
  return {
    ...door,
    knock: async (visitor, params) => {
      const finding = await door.knock(visitor, params);
      const spaceId = named(params, SPACE_ID);
      const wrong = finding.wrong ?? wrongAtASpace(visitor, finding, spaceId);
      return wrong === undefined ? finding : { ...finding, wrong };
    },
  };
}

type Listening = {
  readonly answer: Answer;
  readonly topics: readonly string[];
};

async function listens({ ask, stage }: Visitor, url: URL): Promise<Listening> {
  const ticket = stage.session.ports.createId();
  const headers = { ...TO_STAY, [UPGRADE_HEADER]: ticket };
  const answer = await ask(new Request(url, { headers }));
  const topics = stage.place.hub.takeUpgrade(ticket)?.grants ?? [];
  return { answer, topics: [...topics].sort() };
}

const FOR_EVERYBODY = 'system:';

function wrongNews(
  visitor: Visitor,
  topics: readonly string[]
): string | undefined {
  const { device } = visitor;
  const own = new Set([
    userTopic(device.member),
    ...[...runningSpacesOf(visitor).own].map(roomTopic),
  ]);
  const heard = new Set(
    topics.filter((topic) => !topic.startsWith(FOR_EVERYBODY))
  );
  const extra = [...heard.difference(own)];
  const missing = [...own.difference(heard)];
  return extra.length + missing.length === 0
    ? undefined
    : `the live channel carries ${extra.join(' ') || 'nothing'} of others and lacks ${missing.join(' ') || 'nothing'}`;
}

const liveChannel: Door = {
  schema: z.strictObject({}),
  isPersonal: true,
  knock: async (visitor) => {
    const { device, token } = visitor;
    const url = new URL('/api/pubsub', ORIGIN);
    url.searchParams.set('anonId', device.id);
    if (token !== null) url.searchParams.set('token', token);
    const { answer, topics } = await listens(visitor, url);
    const finding = findingOf(visitor, answer, topics.join(' '));
    const isKnown = finding.status === 'ok' && device.name !== NOBODY;
    const wrong = isKnown ? wrongNews(visitor, topics) : undefined;
    return wrong === undefined ? finding : { ...finding, wrong };
  },
};

const doorOf = (params: unknown): string =>
  topicOf('space', named(params, SPACE_ID));

const doorbell: Door = {
  schema: z.strictObject({ [SPACE_ID]: z.string().min(1) }),
  isPersonal: false,
  knock: async (visitor, params) => {
    const url = new URL(doorbellUrl(doorOf(params)), ORIGIN);
    const { announced } = visitor.stage.place.hub;
    const { answer, topics } = await listens(visitor, url);
    if (!isOpened(answer)) return findingOf(visitor, answer);
    const before = announced.length;
    const rung = await visitor.ask(new Request(url, { method: 'POST' }));
    const heard = announced
      .slice(before)
      .flatMap(({ topic }) => (topics.includes(topic) ? [topic] : []));
    return findingOf(visitor, rung, heard.join(' '));
  },
  expects: (params) => doorbellTopic(doorOf(params)),
};

export const LIVE_DOORS: readonly (readonly [string, Door])[] = [
  ['spaceAdmission', spaceDoor({})],
  ['spaceEntry', spaceDoor(TO_STAY)],
  ['matchAdmission', roomDoor('match', {})],
  ['matchEntry', roomDoor('match', TO_STAY)],
  ['liveChannel', liveChannel],
  ['doorbell', doorbell],
];
