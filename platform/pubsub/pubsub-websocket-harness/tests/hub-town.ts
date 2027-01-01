import { createNoopLogger } from '@platform/logger-shared/logger';
import { readSocketNote } from '@platform/pubsub-websocket-server/attachment-store';
import type { HubDurableObjectState } from '@platform/pubsub-websocket-server/durable-object-hub';
import { createHubDurableObjectClass } from '@platform/pubsub-websocket-server/durable-object-hub';
import {
  createHubPublisher,
  type HubNamespace,
  type HubPublisherOptions,
} from '@platform/pubsub-websocket-server/hub-publisher';
import { createHubRing } from '@platform/pubsub-websocket-server/hub-ring';
import { connectAtHome } from '@platform/pubsub-websocket-server/hub-upgrade';
import {
  encodeFrame,
  parseHubFrame,
} from '@platform/pubsub-websocket-shared/wire';

export type Phone = WebSocket & {
  readonly heard: string[];
  isOpen: boolean;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
};

function createPhone(): Phone {
  let held: unknown = null;
  const heard: string[] = [];
  const phone: Phone = Object.assign(Object.create(null), {
    heard,
    isOpen: true,
    send(raw: string) {
      if (!phone.isOpen) throw new Error('this phone is gone');
      const frame = parseHubFrame(raw);
      if (frame?.op === 'msg') heard.push(frame.data);
    },
    close() {
      phone.isOpen = false;
    },
    serializeAttachment(value: unknown) {
      held = structuredClone(value);
    },
    deserializeAttachment: () => structuredClone(held),
  });
  return phone;
}

export function createPhones() {
  const before = Reflect.get(globalThis, 'WebSocketPair');
  return {
    layOut(): void {
      Reflect.set(globalThis, 'WebSocketPair', function Pair() {
        const phone = createPhone();
        return [phone, phone];
      });
    },
    clearAway(): void {
      Reflect.set(globalThis, 'WebSocketPair', before);
    },
  };
}

type HubObject = InstanceType<ReturnType<typeof createHubDurableObjectClass>>;

type HubRoom = {
  readonly state: HubDurableObjectState;
  readonly phones: Phone[];
  hub: HubObject | null;
};

function marksOf(phone: Phone): readonly string[] {
  return readSocketNote(phone)?.grants ?? [];
}

function isPhone(ws: WebSocket): ws is Phone {
  return 'heard' in ws;
}

export type Trip = 'arrives' | 'lost';

type Travel = (what: string) => Promise<void>;

function createHubStorage(
  travel: Travel
): NonNullable<HubDurableObjectState['storage']> {
  const stored = new Map<string, unknown>();
  return {
    get: async (key) => {
      await travel('a reading');
      return stored.get(key);
    },
    put: async (entries) => {
      await travel('a writing');
      for (const [key, value] of Object.entries(entries))
        stored.set(key, value);
    },
    delete: async () => 0,
    list: async () => new Map(),
  };
}

function openHubRoom(travel: Travel): HubRoom {
  const phones: Phone[] = [];
  const tagsOf = new Map<WebSocket, readonly string[]>();
  const isTagged = (phone: Phone, tag: string | undefined): boolean =>
    tag === undefined || tagsOf.get(phone)?.includes(tag) === true;
  const state: HubDurableObjectState = {
    storage: createHubStorage(travel),
    acceptWebSocket: (ws, tags = []) => {
      if (!isPhone(ws)) return;
      phones.push(ws);
      tagsOf.set(ws, tags);
    },
    getWebSockets: (tag) =>
      phones.filter((phone) => phone.isOpen && isTagged(phone, tag)),
  };
  return { state, phones, hub: null };
}

function createHubRooms(crowdedAt: number, trip: () => Promise<Trip>) {
  const objects = new Map<string, HubRoom>();
  const requests: string[] = [];
  const unreachable = new Set<string>();
  let connections = 0;
  const travel: Travel = async (what) => {
    if ((await trip()) === 'lost') throw new Error(`${what} got lost`);
  };
  const hubs: HubNamespace = {
    idFromName: (name) => ({ name }),
    get: (id) => ({
      fetch: async (request) => {
        const name = String(Reflect.get(id, 'name'));
        requests.push(name);
        await travel('a request');
        if (unreachable.has(name)) throw new Error('object was reset');
        const answer = await awake(name).fetch(request);
        await travel('an answer');
        return answer;
      },
    }),
  };
  const HubClass = createHubDurableObjectClass({
    createId: () => `conn-${String(++connections)}`,
    logger: createNoopLogger(),
    ring: { hubs, crowdedAt },
  });
  function awake(name: string): HubObject {
    let object = objects.get(name);
    if (object === undefined) {
      object = openHubRoom(travel);
      objects.set(name, object);
    }
    object.hub ??= new HubClass(object.state);
    return object.hub;
  }
  return {
    hubs,
    requests,
    unreachable,
    sleep: () => {
      for (const object of objects.values()) object.hub = null;
    },
    crowds: () =>
      new Map(
        [...objects].map(([name, { state }]) => [
          name,
          state.getWebSockets().length,
        ])
      ),
    phoneWith: (mark: string): { phone: Phone; hub: HubObject } | null => {
      for (const [name, { phones }] of objects)
        for (const phone of phones)
          if (phone.isOpen && marksOf(phone).includes(mark))
            return { phone, hub: awake(name) };
      return null;
    },
  };
}

const AT_ONCE = (): Promise<Trip> => Promise.resolve('arrives');

export function openTown(crowdedAt: number, trip = AT_ONCE) {
  const rooms = createHubRooms(crowdedAt, trip);
  const homes = new Map<string, Phone>();
  let phones = 0;
  return {
    ...rooms,
    homes,
    server(options: Omit<HubPublisherOptions, 'ring'> = {}) {
      const ring = createHubRing();
      const publisher = createHubPublisher(rooms.hubs, {
        routeOf: (topic) =>
          topic.startsWith('user:') ? { home: topic } : 'everywhere',
        ...options,
        ring,
      });
      return {
        ring,
        publish: publisher.publish,
        publishBatch: (messages: readonly { topic: string; data: unknown }[]) =>
          publisher.publishBatch?.(messages),
        async connect(person: string, ...also: readonly string[]) {
          const mark = `phone:${String(++phones)}`;
          const topics: [string, ...string[]] = [`user:${person}`, ...also];
          const request = new Request('https://app.example/api/pubsub', {
            headers: { upgrade: 'websocket' },
          });
          const answer = await connectAtHome(
            { hubs: rooms.hubs, ring },
            request,
            [...topics, mark]
          ).catch(() => null);
          const found = answer?.status === 101 ? rooms.phoneWith(mark) : null;
          if (found === null) return null;
          const { hub, phone } = found;
          for (const topic of topics)
            await hub.webSocketMessage(
              phone,
              encodeFrame({ op: 'sub', topic })
            );
          homes.set(person, phone);
          return phone;
        },
      };
    },
  };
}
