import { assert } from '@platform/assert-shared/singleton';
import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';

export type TopicHandler = (data: unknown) => void;

export class TopicHandlers {
  private readonly joinedAt = new Map<Topic, Map<TopicHandler, number>>();
  private joins = 0;

  constructor(private readonly logger: Logger) {}

  get moment(): number {
    return this.joins;
  }

  get topics(): readonly Topic[] {
    return [...this.joinedAt.keys()];
  }

  has(topic: Topic): boolean {
    return this.joinedAt.has(topic);
  }

  add(topic: Topic, handler: TopicHandler): { readonly isFirst: boolean } {
    assert.ok(
      typeof handler === 'function',
      'Subscription requires a topic handler'
    );
    const known = this.joinedAt.get(topic);
    const handlers = known ?? new Map<TopicHandler, number>();
    if (known === undefined) this.joinedAt.set(topic, handlers);
    if (!handlers.has(handler)) handlers.set(handler, ++this.joins);
    return { isFirst: known === undefined };
  }

  remove(topic: Topic, handler: TopicHandler): { readonly isLast: boolean } {
    const handlers = this.joinedAt.get(topic);
    if (handlers === undefined) return { isLast: false };
    handlers.delete(handler);
    if (handlers.size > 0) return { isLast: false };
    this.joinedAt.delete(topic);
    return { isLast: true };
  }

  clear(): void {
    this.joinedAt.clear();
  }

  dispatch(topic: Topic, data: unknown, heardAt: number): void {
    const handlers = this.joinedAt.get(topic);
    if (handlers === undefined) return;
    if (data === undefined) {
      this.logger.warn('malformed payload dropped');
      return;
    }
    for (const [handler, joined] of [...handlers]) {
      if (joined > heardAt) continue;
      try {
        handler(data);
      } catch (error) {
        this.logger.warn('handler error contained', { error: String(error) });
      }
    }
  }
}
