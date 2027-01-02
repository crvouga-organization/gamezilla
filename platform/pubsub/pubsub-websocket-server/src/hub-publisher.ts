import { AsyncLocalStorage } from 'node:async_hooks';
import { crash } from '@platform/assert-shared/crash';
import type { Timers } from '@platform/clock-shared/types';
import type {
  PubSub,
  PubSubBatchMessage,
  PubSubStatus,
} from '@platform/pubsub-shared/interface';
import { PubSubClosedError } from '@platform/pubsub-shared/pubsub-closed-error';
import { PubSubNotSupportedError } from '@platform/pubsub-shared/pubsub-not-supported-error';
import { PubSubPublishError } from '@platform/pubsub-shared/pubsub-publish-error';
import type { Topic } from '@platform/pubsub-shared/topic';
import {
  hubPublishBatchRequest,
  hubPublishRequest,
  PUBSUB_HUB_NAME,
} from './hub-http';
import { createHubRing, type HubNamespace, type HubRing } from './hub-ring';
import {
  type HubSeat,
  hubIndexOf,
  hubNameAt,
  hubsAmong,
  RING_SIZES,
  seated,
} from './hub-seat';

export type { HubNamespace } from './hub-ring';

export type HubRoute =
  | { readonly hub: string }
  | { readonly home: Topic }
  | 'followers'
  | 'everywhere';

export type HubPublisherOptions = {
  readonly routeOf?: (topic: Topic) => HubRoute;
  readonly followersOf?: (
    topics: readonly Topic[]
  ) => Promise<ReadonlyMap<Topic, readonly Topic[]>>;
  readonly ring?: HubRing;
  readonly retry?: {
    readonly timers: Pick<Timers, 'setTimeout'>;
    readonly afterMs: readonly number[];
  };
};

export const HUB_RETRIES_AFTER_MS: readonly number[] = [100, 500, 2_000];

export type LocalHubDispatch = {
  readonly id: object;
  readonly fetch: (request: Request) => Promise<Response>;
};

const localHubStore = new AsyncLocalStorage<LocalHubDispatch>();

export function withLocalHubDispatch<T>(
  local: LocalHubDispatch,
  run: () => Promise<T>
): Promise<T> {
  crash(local !== null && local !== undefined, 'local hub dispatch required');
  crash(local.id !== null && local.id !== undefined, 'local hub id required');
  return localHubStore.run(local, run);
}

function sameHubId(a: object, b: object): boolean {
  if (a === b) return true;
  if ('equals' in a && typeof a.equals === 'function') {
    return Boolean((a as { equals(other: object): boolean }).equals(b));
  }
  const sa = String(a);
  return sa !== '[object Object]' && sa === String(b);
}

async function sendToHub(
  namespace: HubNamespace,
  hubName: string,
  request: Request
): Promise<Response> {
  let response: Response;
  try {
    const targetId = namespace.idFromName(hubName);
    const local = localHubStore.getStore();
    response =
      local !== undefined && sameHubId(targetId, local.id)
        ? await local.fetch(request)
        : await namespace.get(targetId).fetch(request);
  } catch (error) {
    throw new PubSubPublishError(
      `Publish error: hub unreachable (${String(error)})`
    );
  }
  await response.body?.cancel();
  if (!response.ok) {
    throw new PubSubPublishError(
      `Publish error: hub answered ${String(response.status)}`,
      response.status
    );
  }
  return response;
}

function isRefusal(error: unknown): boolean {
  return (
    error instanceof PubSubPublishError &&
    error.status !== undefined &&
    error.status < 500
  );
}

async function untilHeard<T>(
  send: () => Promise<T>,
  retry: HubPublisherOptions['retry']
): Promise<T> {
  for (const waitMs of retry?.afterMs ?? []) {
    try {
      return await send();
    } catch (error) {
      if (isRefusal(error)) throw error;
      await new Promise<void>((resolve) => {
        retry?.timers.setTimeout(resolve, waitMs);
      });
    }
  }
  return await send();
}

type Followers = ReadonlyMap<Topic, readonly Topic[]>;
type Address = { readonly name: string; readonly seat: HubSeat | null };
type Parcel = Address & { readonly messages: PubSubBatchMessage[] };

function addressesOf(
  topic: Topic,
  route: HubRoute,
  followers: Followers | null,
  count: number
): readonly Address[] {
  if (typeof route === 'object' && 'hub' in route)
    return [{ name: route.hub, seat: null }];
  const homes =
    typeof route === 'object'
      ? [route.home]
      : route === 'followers'
        ? followers?.get(topic)
        : undefined;
  const indexes =
    homes === undefined
      ? hubsAmong(count)
      : new Set(homes.map((home) => hubIndexOf(home, count)));
  return [...indexes].map((index) => ({
    name: hubNameAt(index),
    seat: { index, count },
  }));
}

type DeliveryArgs = {
  readonly namespace: HubNamespace;
  readonly ring: HubRing;
  readonly options: HubPublisherOptions;
  readonly requestFor: (messages: readonly PubSubBatchMessage[]) => Request;
};

class Delivery {
  private readonly sent = new Set<string>();
  private readonly failures: unknown[] = [];
  private followers: Promise<Followers | null> | null = null;

  constructor(
    private readonly messages: readonly PubSubBatchMessage[],
    private readonly args: DeliveryArgs
  ) {}

  async run(): Promise<void> {
    const { ring } = this.args;
    let packedFor = 0;
    for (
      let size = 0;
      size < RING_SIZES && packedFor !== ring.count();
      size += 1
    ) {
      packedFor = ring.count();
      const parcels = await this.pack(packedFor);
      await Promise.all(parcels.map((parcel) => this.post(parcel)));
    }
    if (this.failures.length > 0) throw this.failures[0];
  }

  private async pack(count: number): Promise<readonly Parcel[]> {
    const { routeOf = () => ({ hub: PUBSUB_HUB_NAME }) } = this.args.options;
    const routes = this.messages.map(({ topic }) => routeOf(topic));
    const followers = count > 1 ? await this.followersAmong(routes) : null;
    const parcels = new Map<string, Parcel>();
    for (const [at, message] of this.messages.entries()) {
      const route = routes[at];
      if (route === undefined) continue;
      for (const address of addressesOf(
        message.topic,
        route,
        followers,
        count
      )) {
        const letter = `${address.name}|${String(at)}`;
        if (this.sent.has(letter)) continue;
        this.sent.add(letter);
        const parcel = parcels.get(address.name) ?? {
          ...address,
          messages: [],
        };
        parcel.messages.push(message);
        parcels.set(address.name, parcel);
      }
    }
    return [...parcels.values()];
  }

  private async followersAmong(
    routes: readonly HubRoute[]
  ): Promise<Followers | null> {
    crash(routes.length === this.messages.length, 'each message has a route');
    const topics = this.messages.flatMap(({ topic }, at) =>
      routes[at] === 'followers' ? [topic] : []
    );
    const { followersOf } = this.args.options;
    if (topics.length === 0 || followersOf === undefined) return null;
    this.followers ??= followersOf(topics).catch(() => null);
    return await this.followers;
  }

  private async post({ messages, name, seat }: Parcel): Promise<void> {
    const { namespace, options, requestFor, ring } = this.args;
    try {
      const heard = await untilHeard(
        () => sendToHub(namespace, name, seated(requestFor(messages), seat)),
        options.retry
      );
      ring.learn(heard);
    } catch (error) {
      this.failures.push(error);
    }
  }
}

export function createHubPublisher(
  namespace: HubNamespace,
  options: HubPublisherOptions = {}
): PubSub {
  let closed = false;
  const ring = options.ring ?? createHubRing();
  const deliver = (
    messages: readonly PubSubBatchMessage[],
    requestFor: DeliveryArgs['requestFor']
  ) => new Delivery(messages, { namespace, ring, options, requestFor }).run();
  return {
    async publish(topic: Topic, data: unknown): Promise<void> {
      if (closed) throw new PubSubClosedError();
      await deliver([{ topic, data }], () => hubPublishRequest(topic, data));
    },
    async publishBatch(messages: readonly PubSubBatchMessage[]): Promise<void> {
      if (closed) throw new PubSubClosedError();
      await deliver(messages, hubPublishBatchRequest);
    },
    subscribe(): () => void {
      if (closed) throw new PubSubClosedError();
      throw new PubSubNotSupportedError(
        'createHubPublisher does not support subscribe'
      );
    },
    status(): PubSubStatus {
      return closed ? 'down' : 'connected';
    },
    onStatus: () => () => undefined,
    close(): void {
      closed = true;
    },
  };
}
