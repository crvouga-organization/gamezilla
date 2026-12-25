import type { Findings } from '@libs/storage-scenarios-harness-ts/kept-contracts';
import type { Schedule } from '@libs/storage-scenarios-harness-ts/postgres-cluster';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { Session } from '@pkgs/harness-root-shared-ts/runtime-types';
import type {
  createWebSocketPubSub,
  WebSocketPubSubOptions,
} from '@pkgs/pubsub-websocket-shared-ts/create-websocket-pubsub';
import type { SimulatedHub } from './simulated-hub';

export const TOPICS = ['lobby', 'room:red', 'room:blue'] as const;
export type RoomTopic = (typeof TOPICS)[number];

const GUESTS: Readonly<Record<RoomTopic, readonly number[]>> = {
  lobby: [0, 1, 2],
  'room:red': [0, 1],
  'room:blue': [2],
};
export const PEOPLE = GUESTS.lobby.length;

export function everybody(): readonly number[] {
  return GUESTS.lobby;
}

type BroadcastRule = 'said' | 'order' | 'invited' | 'missed' | 'back' | 'ended';

export type Client = ReturnType<typeof createWebSocketPubSub>;

export type BroadcastParts = {
  readonly clientOf?: (client: Client) => Client;
  readonly publisherOf?: (publisher: Client) => Client;
  readonly guestsOf?: (person: number) => readonly RoomTopic[];
  readonly options?: Partial<WebSocketPubSubOptions>;
};

export type Said = {
  readonly id: number;
  readonly topic: RoomTopic;
  readonly begun: number;
  done: number;
  via: object | null;
};

export type Visit = { readonly end: () => void; isOver: boolean };

export type Person = {
  readonly at: number;
  readonly pubsub: Client;
  readonly visits: Map<RoomTopic, Visit>;
  readonly heard: Said[];
  readonly ticket: { isValid: boolean; isReachable: boolean };
  changes: number;
};

export type Claim = {
  readonly person: Person;
  readonly said: Said;
  readonly visit: Visit;
  readonly link: object | null;
};

export type BroadcastWorld = {
  readonly hub: SimulatedHub;
  readonly parts: BroadcastParts;
  readonly schedule: Schedule;
  readonly timers: Session['ports']['timers'];
  readonly people: readonly Person[];
  readonly said: Said[];
  readonly claims: Claim[];
  readonly findings: Findings<BroadcastRule>;
  readonly tally: { running: number; turn: number; latest: string };
};

export function isInvited(person: number, topic: RoomTopic): boolean {
  return GUESTS[topic].includes(person);
}

export function guestTopics(person: number): readonly RoomTopic[] {
  return TOPICS.filter((topic) => isInvited(person, topic));
}

export function topicAt(at: number): RoomTopic {
  const topic = TOPICS[at];
  assert.defined(topic, `there is no topic ${String(at)}`);
  return topic;
}

export function personAt({ people }: BroadcastWorld, at: number): Person {
  const person = people[at];
  assert.defined(person, `there is no person ${String(at)}`);
  return person;
}

export function idIn(data: unknown): number | null {
  if (typeof data !== 'object' || data === null || !('id' in data)) return null;
  return typeof data.id === 'number' ? data.id : null;
}
