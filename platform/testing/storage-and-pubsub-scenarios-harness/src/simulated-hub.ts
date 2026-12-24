import type { Schedule } from '@platform/storage-scenarios-harness/postgres-cluster';
import { createNoopLogger } from '@platform/logger-shared/logger';
import type { HubDurableObjectState } from '@platform/pubsub-websocket-server/durable-object-hub';
import { createHubDurableObjectClass } from '@platform/pubsub-websocket-server/durable-object-hub';
import {
  encodeHubGrants,
  HUB_GRANTS_HEADER,
} from '@platform/pubsub-websocket-server/hub-http';
import type { HubNamespace } from '@platform/pubsub-websocket-server/hub-publisher';
import type { OpenSocket } from '@platform/pubsub-websocket-shared/socket';
import {
  KEEPALIVE_PING,
  KEEPALIVE_PONG,
} from '@platform/pubsub-websocket-shared/wire';
import type { SimulatedSocket } from './simulated-socket';
import {
  breakOff,
  createSimulatedSocket,
  letGo,
  stop,
} from './simulated-socket';

export type RequestTrouble = 'request-lost' | 'answer-lost';

type Hub = InstanceType<ReturnType<typeof createHubDurableObjectClass>>;
type Links = Set<SimulatedSocket>;
type Watch = () => () => void;

type DurableObject = {
  readonly awake: () => Hub;
  readonly forget: () => void;
  readonly isAwake: () => boolean;
};

export type SimulatedHub = {
  readonly openSocketFor: (
    person: number,
    admit: () => readonly string[] | null
  ) => OpenSocket;
  readonly namespaceFor: (watch: Watch) => HubNamespace;
  readonly forge: (person: number, frame: string) => void;
  readonly isDelivering: (person: number) => boolean;
  readonly cut: (person: number) => void;
  readonly hold: (person: number) => () => void;
  readonly silence: (person: number) => void;
  readonly sleep: () => void;
  readonly restart: () => void;
  readonly arm: (trouble: RequestTrouble) => void;
  readonly calm: () => void;
  readonly state: () => {
    readonly connections: number;
    readonly troubles: number;
    readonly isAwake: boolean;
  };
};

type Globals = { WebSocketPair?: unknown; [name: string]: unknown };

function whilePairIs<T>(server: WebSocket, open: () => T): T {
  const globals: Globals = globalThis;
  const before = globals.WebSocketPair;
  const pair = [server, server];
  globals.WebSocketPair = function Pair() {
    return pair;
  };
  try {
    return open();
  } finally {
    globals.WebSocketPair = before;
  }
}

function stateOver(links: Links): HubDurableObjectState {
  return {
    storage: {
      get: async () => undefined,
      put: async () => undefined,
      delete: async () => 0,
      list: async () => new Map(),
    },
    acceptWebSocket: (accepted, tags = []) => {
      const link = [...links].find(({ server }) => server === accepted);
      if (link === undefined) return;
      link.isKnownToHub = true;
      link.tags.push(...tags);
    },
    getWebSockets: (tag) =>
      [...links]
        .filter((link) => link.isKnownToHub)
        .filter(({ tags }) => tag === undefined || tags.includes(tag))
        .map(({ server }) => server),
  };
}

function durableObject(links: Links): DurableObject {
  const names = { next: 0 };
  const HubObject = createHubDurableObjectClass({
    createId: () => {
      names.next += 1;
      return `connection-${String(names.next)}`;
    },
    logger: createNoopLogger(),
  });
  const state = stateOver(links);
  const memory: { hub: Hub | null } = { hub: null };
  return {
    awake: () => {
      memory.hub ??= new HubObject(state);
      return memory.hub;
    },
    forget: () => {
      memory.hub = null;
    },
    isAwake: () => memory.hub !== null,
  };
}

function upgradeWith(grants: readonly string[]): Request {
  return new Request('https://pubsub-hub/connect', {
    headers: {
      upgrade: 'websocket',
      [HUB_GRANTS_HEADER]: encodeHubGrants(grants),
    },
  });
}

function requestsTo(
  { awake }: DurableObject,
  schedule: Schedule,
  { armed, watch }: { readonly armed: RequestTrouble[]; readonly watch: Watch }
): (request: Request) => Promise<Response> {
  return (request) => {
    const answer = Promise.withResolvers<Response>();
    const lose = (): void =>
      schedule(() => answer.reject(new Error('Network connection lost.')));
    schedule(() => {
      const trouble = armed.pop();
      if (trouble === 'request-lost') {
        lose();
        return;
      }
      const handled = watch();
      void awake()
        .fetch(request)
        .then((response) => {
          handled();
          if (trouble === 'answer-lost') lose();
          else schedule(() => answer.resolve(response));
        });
    });
    return answer.promise;
  };
}

function doorOf(
  object: DurableObject,
  links: Links,
  watchFrame: (raw: string) => () => void
) {
  return {
    enter: (link: SimulatedSocket, grants: readonly string[] | null): void => {
      if (grants === null) {
        links.delete(link);
        link.down.send(link.end);
        return;
      }
      link.down.send(link.open);
      void whilePairIs(link.server, () =>
        object.awake().fetch(upgradeWith(grants))
      );
    },
    hear: (link: SimulatedSocket, raw: string): void => {
      if (!links.has(link)) return;
      if (raw === KEEPALIVE_PING) {
        link.server.send(KEEPALIVE_PONG);
        return;
      }
      const handled = watchFrame(raw);
      void object.awake().webSocketMessage(link.server, raw).then(handled);
    },
    lose: (link: SimulatedSocket): void => {
      if (links.delete(link) && link.isKnownToHub)
        void object.awake().webSocketClose(link.server);
    },
  };
}

export function createSimulatedHub(
  schedule: Schedule,
  watchFrame: (raw: string) => () => void
): SimulatedHub {
  const links: Links = new Set();
  const latest = new Map<number, SimulatedSocket>();
  const held: Links = new Set();
  const armed: RequestTrouble[] = [];
  const object = durableObject(links);
  const door = doorOf(object, links, watchFrame);
  const withLink = (
    person: number,
    act: (link: SimulatedSocket) => void
  ): void => {
    const link = latest.get(person);
    if (link !== undefined && links.has(link)) act(link);
  };
  const release = (link: SimulatedSocket): void => {
    if (held.delete(link)) letGo(link);
  };
  const connect =
    (person: number, admit: () => readonly string[] | null): OpenSocket =>
    (_url, handlers) => {
      const link = createSimulatedSocket(schedule, handlers, (closed) =>
        links.delete(closed)
      );
      links.add(link);
      latest.set(person, link);
      link.up.send(() => door.enter(link, admit()));
      return {
        send: (raw) => {
          if (link.isOpen) link.up.send(() => door.hear(link, raw));
        },
        close: () => {
          link.isOpen = false;
          link.up.send(() => door.lose(link));
        },
      };
    };
  return {
    openSocketFor: connect,
    namespaceFor: (watch) => {
      const fetch = requestsTo(object, schedule, { armed, watch });
      return { idFromName: (name) => ({ name }), get: () => ({ fetch }) };
    },
    forge: (person, frame) =>
      withLink(person, (link) => link.up.send(() => door.hear(link, frame))),
    isDelivering: (person) => latest.get(person)?.down.isWaiting() ?? false,
    ...troublesOf({ links, held, armed, object, withLink, release }, door.lose),
  };
}

function troublesOf(
  hub: {
    readonly links: Links;
    readonly held: Links;
    readonly armed: RequestTrouble[];
    readonly object: DurableObject;
    readonly release: (link: SimulatedSocket) => void;
    readonly withLink: (
      person: number,
      act: (link: SimulatedSocket) => void
    ) => void;
  },
  lose: (link: SimulatedSocket) => void
) {
  const { links, held, armed, object, withLink, release } = hub;
  return {
    cut: (person: number) =>
      withLink(person, (link) => {
        breakOff(link);
        link.up.send(() => lose(link));
      }),
    hold: (person: number) => {
      const stopped: SimulatedSocket[] = [];
      withLink(person, (link) => {
        stop(link);
        held.add(link);
        stopped.push(link);
      });
      return () => {
        for (const link of stopped) release(link);
      };
    },
    silence: (person: number) =>
      withLink(person, (link) => {
        stop(link);
        link.isSilent = true;
      }),
    sleep: object.forget,
    restart: () => {
      object.forget();
      for (const link of links) breakOff(link);
      links.clear();
    },
    arm: (trouble: RequestTrouble) => {
      armed.push(trouble);
    },
    calm: () => {
      armed.length = 0;
      for (const link of [...held]) release(link);
    },
    state: () => ({
      connections: links.size,
      troubles: armed.length,
      isAwake: object.isAwake(),
    }),
  };
}
