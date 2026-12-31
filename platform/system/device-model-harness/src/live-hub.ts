import { createLogger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import { createHubHost } from '@platform/pubsub-websocket-server/hub-host';
import type { HubPublishBody } from '@platform/pubsub-websocket-server/hub-http';
import {
  HUB_PUBLISH_BATCH_PATH,
  readHubPublish,
  readHubPublishBatch,
} from '@platform/pubsub-websocket-server/hub-http';
import type { PositionsByTopic } from '@platform/pubsub-websocket-shared/wire';
import { parsePush } from '@platform/sync-engine-client/push-subscriptions';
import type { PushMessage } from '@platform/sync-engine-shared/v2';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

export const UPGRADE_HEADER = 'x-scenario-upgrade';

export type Announcement = {
  readonly topic: string;
  readonly number: string | null;
  readonly tables: readonly string[];
  readonly rows: NonNullable<PushMessage['rows']>;
};

type Host = ReturnType<typeof createHubHost>;

export type LiveHub = Host & {
  readonly announced: readonly Announcement[];
  readonly way: {
    isBlocked: () => boolean;
    isDatabaseAway: () => boolean;
  };
};

type ReadNumbers = (topics: readonly Topic[]) => Promise<PositionsByTopic>;

function announcementIn(topic: string, data: unknown): Announcement {
  const push = parsePush(data);
  return {
    topic,
    number: push?.pushSeq ?? null,
    tables: push?.tables ?? [],
    rows: push?.rows ?? {},
  };
}

async function messagesIn(
  request: Request
): Promise<readonly HubPublishBody[]> {
  if (new URL(request.url).pathname.endsWith(HUB_PUBLISH_BATCH_PATH))
    return (await readHubPublishBatch(request)) ?? [];
  const message = await readHubPublish(request);
  return message === null ? [] : [message];
}

const CONNECTION_LOST = 'Network connection lost.';

export function openHub(
  { ports }: Session,
  readNumbers?: ReadNumbers
): LiveHub {
  const { clock, createId, timers } = ports;
  const announced: Announcement[] = [];
  const way: LiveHub['way'] = {
    isBlocked: () => false,
    isDatabaseAway: () => false,
  };
  const logger = createLogger({ name: 'live-hub', now: clock.now });
  const host: Host = createHubHost({
    createId,
    logger,
    upgradeHeader: UPGRADE_HEADER,
    positions: readNumbers && {
      timers,
      read: async (topics) => {
        if (way.isDatabaseAway()) throw new Error(CONNECTION_LOST);
        return readNumbers(topics);
      },
      onFailure: (error) => {
        logger.warn('topic positions could not be read', { error });
      },
    },
    publishVia: async (request) => {
      if (way.isBlocked()) throw new Error(CONNECTION_LOST);
      const messages = await messagesIn(request.clone());
      for (const { topic, data } of messages)
        announced.push(announcementIn(topic, JSON.parse(data)));
      return host.publish(request);
    },
  });
  return {
    ...host,
    announced,
    way,
    publishDirect: (topic, data) => {
      announced.push(announcementIn(topic, data));
      return host.publishDirect(topic, data);
    },
  };
}
