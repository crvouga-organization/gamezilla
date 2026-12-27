import { createNoopLogger } from '@platform/logger-shared/logger';
import { createHubPublisher } from '@platform/pubsub-websocket-server/hub-publisher';
import { createWebSocketPubSub } from '@platform/pubsub-websocket-shared/create-websocket-pubsub';
import {
  encodeFrame,
  parseClientFrame,
} from '@platform/pubsub-websocket-shared/wire';
import { noFindings } from '@platform/storage-scenarios-harness/kept-contracts';
import { scheduleOn } from '@platform/storage-scenarios-harness/postgres-cluster';
import type { Session } from '@platform/test-runtime-shared/runtime-types';
import { hear, watchMessage } from './heard-messages';
import type {
  BroadcastParts,
  BroadcastWorld,
  Person,
  RoomTopic,
  Said,
  Visit,
} from './invited-people';
import {
  everybody,
  guestTopics,
  idIn,
  isInvited,
  personAt,
  TOPICS,
  topicAt,
} from './invited-people';
import { createSimulatedHub } from './simulated-hub';

const NOT_YET = Number.POSITIVE_INFINITY;

function nextTurn({ tally }: BroadcastWorld): number {
  tally.turn += 1;
  return tally.turn;
}

function openPerson(
  session: Session,
  { hub, parts, schedule }: Pick<BroadcastWorld, 'hub' | 'parts' | 'schedule'>,
  at: number
): Person {
  const { timers, random } = session.ports;
  const ticket = { isValid: true, isReachable: true, isFresh: false };
  const topics = parts.guestsOf?.(at) ?? guestTopics(at);
  const pubsub = createWebSocketPubSub({
    url: 'wss://app.example/api/pubsub',
    credentials: (fresh) => {
      const answer = Promise.withResolvers<Readonly<Record<string, string>>>();
      schedule(() => {
        ticket.isFresh = fresh;
        if (fresh) ticket.isValid = true;
        hub.faults.visit('ticketIsNotSent', [at], !ticket.isReachable);
        if (ticket.isReachable) answer.resolve({ ticket: String(at) });
        else answer.reject(new TypeError('fetch failed'));
        ticket.isReachable = true;
      });
      return answer.promise;
    },
    openSocket: hub.openSocketFor(at, () => {
      if (!ticket.isFresh || !ticket.isValid)
        hub.faults.visit('ticketExpires', [at], !ticket.isValid);
      return ticket.isValid ? topics : null;
    }),
    timers,
    random,
    logger: createNoopLogger(),
    ...parts.options,
  });
  session.onDispose(() => pubsub.close());
  const person: Person = {
    at,
    ticket,
    pubsub: parts.clientOf?.(pubsub) ?? pubsub,
    visits: new Map(),
    heard: [],
    changes: 0,
  };
  person.pubsub.onStatus(() => {
    person.changes += 1;
  });
  return person;
}

export async function startBroadcast(
  session: Session,
  parts: BroadcastParts
): Promise<BroadcastWorld> {
  const schedule = scheduleOn(session);
  const said: Said[] = [];
  const hub = createSimulatedHub(schedule, (raw) => {
    const frame = parseClientFrame(raw);
    if (frame?.op !== 'pub') return () => undefined;
    const id = idIn(JSON.parse(frame.data));
    const message = said.find((one) => one.id === id);
    return message === undefined
      ? () => undefined
      : watchMessage(world, message);
  });
  const world: BroadcastWorld = {
    hub,
    parts,
    schedule,
    said,
    timers: session.ports.timers,
    people: everybody().map((at) =>
      openPerson(session, { hub, parts, schedule }, at)
    ),
    claims: [],
    findings: noFindings(),
    tally: { running: 0, turn: 0, latest: 'nothing yet' },
  };
  return world;
}

function freeTopic({ visits }: Person, where: number): RoomTopic | undefined {
  const free = TOPICS.filter((topic) => !visits.has(topic));
  return free[where % Math.max(1, free.length)];
}

export function join(world: BroadcastWorld, at: number, where: number): void {
  const person = personAt(world, at);
  const topic = freeTopic(person, where);
  if (topic === undefined) return;
  const visit: Visit = {
    isOver: false,
    end: person.pubsub.subscribe(topic, (data) =>
      hear(world, person, { topic, visit }, data)
    ),
  };
  person.visits.set(topic, visit);
}

export function leave(world: BroadcastWorld, at: number, where: number): void {
  const { visits } = personAt(world, at);
  const open = [...visits.entries()];
  const found = open[where % Math.max(1, open.length)];
  if (found === undefined) return;
  const [topic, visit] = found;
  visits.delete(topic);
  visit.isOver = true;
  visit.end();
}

export function comeAndGo(
  world: BroadcastWorld,
  at: number,
  where: number
): void {
  const { visits } = personAt(world, at);
  if (visits.size === TOPICS.length) leave(world, at, where);
  join(world, at, where);
  const newest = visits.size - 1;
  leave(world, at, newest);
  join(world, at, where);
}

function say(world: BroadcastWorld, topic: RoomTopic): Said {
  const said = {
    id: world.said.length,
    topic,
    begun: nextTurn(world),
    done: NOT_YET,
    via: null,
  };
  world.said.push(said);
  return said;
}

function publish(
  { tally }: BroadcastWorld,
  work: () => Promise<void>,
  then: () => void
): void {
  tally.running += 1;
  void work()
    .then(then, () => {
      tally.latest = 'publish failed';
    })
    .finally(() => {
      tally.running -= 1;
    });
}

export function announce(
  world: BroadcastWorld,
  places: readonly number[]
): void {
  const { hub, parts } = world;
  const batch = {};
  const messages = places.map((where) => say(world, topicAt(where)));
  if (messages.length > 1) for (const message of messages) message.via = batch;
  const plain = createHubPublisher(
    hub.namespaceFor(() => {
      const handled = messages.map((message) => watchMessage(world, message));
      return () => {
        for (const settle of handled) settle();
      };
    })
  );
  const publisher = parts.publisherOf?.(plain) ?? plain;
  const batchOf = messages.map(({ id, topic }) => ({ topic, data: { id } }));
  const [only] = batchOf;
  publish(
    world,
    async () =>
      only !== undefined && batchOf.length === 1
        ? publisher.publish(only.topic, only.data)
        : publisher.publishBatch?.(batchOf),
    () => {
      for (const message of messages) message.done = nextTurn(world);
    }
  );
}

export function tell(world: BroadcastWorld, at: number, where: number): void {
  const { pubsub } = personAt(world, at);
  const said = say(world, topicAt(where));
  publish(
    world,
    () => pubsub.publish(said.topic, { id: said.id }),
    () => {
      said.via = pubsub.connection?.() ?? null;
    }
  );
}

export function intrude(
  world: BroadcastWorld,
  at: number,
  where: number
): void {
  const topic = topicAt(where);
  if (isInvited(at, topic)) return;
  const data = JSON.stringify({ id: `forged by ${String(at)}` });
  world.hub.forge(at, encodeFrame({ op: 'pub', topic, data }));
}

export function stall(world: BroadcastWorld, at: number, ms: number): void {
  world.timers.setTimeout(world.hub.hold(at, ms), ms);
}
