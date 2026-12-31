import type { Topic } from '@platform/pubsub-shared/topic';
import type { HubRoute } from '@platform/pubsub-websocket-server/hub-publisher';
import { createHubRing } from '@platform/pubsub-websocket-server/hub-ring';
import {
  doorbellHubName,
  isDoorbellTopic,
} from '@product/app-module-shared/doorbell';
import type { TopicFollowers } from '@product/app-module-shared/server';
import { isUserTopic, userTopic } from '@product/app-module-shared/sync';

export const liveHubs = createHubRing();

export function hubRouteOf(topic: Topic): HubRoute {
  if (isDoorbellTopic(topic)) return { hub: doorbellHubName(topic) };
  return isUserTopic(topic) ? { home: topic } : 'followers';
}

type FindFollowers = (topics: readonly Topic[]) => Promise<TopicFollowers>;

function createFollowersSlot() {
  let find: FindFollowers | undefined;
  return {
    set: (next: FindFollowers | undefined) => {
      find = next;
    },
    get: () => find,
  };
}

const slot = createFollowersSlot();

export const setTopicFollowers = slot.set;

export async function homesOfFollowers(
  topics: readonly Topic[]
): Promise<ReadonlyMap<Topic, readonly Topic[]>> {
  const followers = (await slot.get()?.(topics)) ?? new Map();
  return new Map(
    [...followers].map(([topic, people]) => [topic, people.map(userTopic)])
  );
}
