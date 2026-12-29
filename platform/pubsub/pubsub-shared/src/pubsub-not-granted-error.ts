import type { Topic } from './topic';

export class PubSubNotGrantedError extends Error {
  override readonly name = 'PubSubNotGrantedError';

  constructor(topic: Topic) {
    super(`Publish error: ${topic} is not granted to this connection`);
  }
}
