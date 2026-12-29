import type { Topic } from './topic';

export type PubSubStatus = 'connected' | 'connecting' | 'down';

export type PubSubBatchMessage = {
  readonly topic: Topic;
  readonly data: unknown;
};

export type PubSubConnection = {
  readonly positions?: ReadonlyMap<Topic, string> | undefined;
  readonly returnWithinMs?: number | undefined;
};

export interface PubSub {
  publish(topic: Topic, data: unknown): Promise<void>;
  publishBatch?(messages: readonly PubSubBatchMessage[]): Promise<void>;
  subscribe(topic: Topic, handler: (data: unknown) => void): () => void;
  status(): PubSubStatus;
  connection?(): PubSubConnection | null;
  look?(how: 'now' | 'patiently'): Promise<boolean>;
  onStatus(cb: (s: PubSubStatus) => void): () => void;
  close(): void;
}
