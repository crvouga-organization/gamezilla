import { PubSubPublishError } from './pubsub-publish-error';
import type { Topic } from './topic';

export class PubSubTopicNotGrantedError extends PubSubPublishError {
  constructor(topic: Topic) {
    super(`Publish error: ${topic} is not granted to this connection`);
  }
}
