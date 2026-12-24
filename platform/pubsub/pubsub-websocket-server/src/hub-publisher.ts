import type {
  PubSub,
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

export type HubNamespace = {
  idFromName(name: string): object;
  get(id: object): { fetch: (request: Request) => Promise<Response> };
};

export function createHubPublisher(namespace: HubNamespace): PubSub {
  let closed = false;
  const hub = () => namespace.get(namespace.idFromName(PUBSUB_HUB_NAME));
  return {
    async publish(topic: Topic, data: unknown): Promise<void> {
      if (closed) throw new PubSubClosedError();
      const request = hubPublishRequest(topic, data);
      let response: Response;
      try {
        response = await hub().fetch(request);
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
    },
    async publishBatch(messages): Promise<void> {
      if (closed) throw new PubSubClosedError();
      if (messages.length === 0) return;
      const request = hubPublishBatchRequest(messages);
      let response: Response;
      try {
        response = await hub().fetch(request);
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
