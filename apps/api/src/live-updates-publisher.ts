import type { Timers } from '@platform/clock-shared/types';
import type { PubSub } from '@platform/pubsub-shared/interface';
import {
  createHubPublisher,
  HUB_RETRIES_AFTER_MS,
  type HubNamespace,
} from '@platform/pubsub-websocket-server/hub-publisher';
import {
  homesOfFollowers,
  hubRouteOf,
  liveHubs,
} from '@product/app-pubsub-server/hub-routes';

export function hubPublisher(
  namespace: HubNamespace | undefined,
  timers: Timers
): PubSub | null {
  if (namespace === undefined) return null;
  return createHubPublisher(namespace, {
    routeOf: hubRouteOf,
    followersOf: homesOfFollowers,
    ring: liveHubs,
    retry: { timers, afterMs: HUB_RETRIES_AFTER_MS },
  });
}
