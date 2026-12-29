import { assert } from '@platform/assert-shared/singleton';
import { createReminder } from '@platform/clock-shared/reminder';
import type { Timers } from '@platform/clock-shared/types';
import type {
  PubSub,
  PubSubConnection,
  PubSubStatus,
} from '@platform/pubsub-shared/interface';
import type { Topic } from '@platform/pubsub-shared/topic';

export type ReadPositions = (
  topics: readonly Topic[]
) => Promise<Readonly<Record<Topic, string>> | null>;

export type PlacedPubSubOptions = {
  readonly inner: PubSub;
  readonly timers: Timers;
  readonly read: ReadPositions;
};

const FIRST_RETRY_MS = 1_000;
const LAST_RETRY_MS = 8_000;

type Link = PubSubConnection & {
  readonly positions: Map<Topic, string>;
  readonly asked: Set<Topic>;
  unanswered: number;
  isQueued: boolean;
};

export function createPlacedPubSub(options: PlacedPubSubOptions): PubSub {
  return new PlacedPubSub(options);
}

type Retry = {
  readonly isWaiting: () => boolean;
  readonly later: () => void;
  readonly stop: () => void;
  readonly succeeded: () => void;
};

function createRetry(timers: Timers, onDue: () => void): Retry {
  const reminder = createReminder(timers, onDue);
  let failures = 0;
  return {
    isWaiting: reminder.isSet,
    later(): void {
      if (reminder.isSet()) return;
      reminder.setIn(Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** failures));
      failures += 1;
    },
    stop: reminder.clear,
    succeeded: () => {
      failures = 0;
    },
  };
}

function assertConsistent({
  isConsistent,
}: {
  readonly isConsistent: boolean;
}): void {
  assert.ok(isConsistent, 'PlacedPubSub: connected means an open link');
}

class PlacedPubSub implements PubSub {
  private readonly followers = new Map<Topic, number>();
  private readonly listeners = new Set<(status: PubSubStatus) => void>();
  private readonly stopInner: () => void;
  private readonly retry: Retry;
  private link: Link | null = null;
  private shown: PubSubStatus = 'connecting';
  private closed = false;

  constructor(private readonly options: PlacedPubSubOptions) {
    const turn = () => this.innerTurned();
    this.retry = createRetry(options.timers, turn);
    this.stopInner = options.inner.onStatus(turn);
    this.innerTurned();
    assertConsistent(this);
  }

  publish(topic: Topic, data: unknown): Promise<void> {
    return this.options.inner.publish(topic, data);
  }

  subscribe(topic: Topic, handler: (data: unknown) => void): () => void {
    const leave = this.options.inner.subscribe(topic, handler);
    const followers = this.followers.get(topic) ?? 0;
    this.followers.set(topic, followers + 1);
    if (followers === 0 && this.link !== null) this.placeSoon(this.link);
    let hasLeft = false;
    return () => {
      leave();
      if (hasLeft) return;
      hasLeft = true;
      this.leave(topic);
    };
  }

  status(): PubSubStatus {
    return this.closed ? 'down' : this.shown;
  }

  connection(): PubSubConnection | null {
    return this.link;
  }

  async look(how: 'now' | 'patiently'): Promise<boolean> {
    const { link } = this;
    if (link === null) {
      if (how === 'now' && this.retry.isWaiting()) this.return();
      return false;
    }
    const isAnswered = await this.readInto(link, [...this.followers.keys()]);
    if (this.link !== link) return false;
    if (!isAnswered) this.abandon();
    return isAnswered && link.positions.size > 0;
  }

  onStatus(listener: (status: PubSubStatus) => void): () => void {
    if (this.closed) return () => undefined;
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.link = null;
    this.listeners.clear();
    this.retry.stop();
    this.stopInner();
    this.options.inner.close();
    assertConsistent(this);
  }

  get isConsistent(): boolean {
    if (this.link !== null) return !this.closed;
    return this.status() !== 'connected';
  }

  private innerTurned(): void {
    if (this.closed) return;
    const status = this.options.inner.status();
    if (status !== 'connected') this.lose(status);
    else if (this.link === null) this.return();
  }

  private return(): void {
    this.retry.stop();
    const link: Link = {
      positions: new Map(),
      asked: new Set(),
      unanswered: 0,
      isQueued: false,
    };
    this.link = link;
    this.placeSoon(link);
    assertConsistent(this);
  }

  private placeSoon(link: Link): void {
    this.show('connecting');
    if (link.isQueued) return;
    link.isQueued = true;
    queueMicrotask(() => void this.place(link));
  }

  private async place(link: Link): Promise<void> {
    link.isQueued = false;
    const topics = [...this.followers.keys()].filter(
      (topic) => !link.asked.has(topic)
    );
    for (const topic of topics) link.asked.add(topic);
    link.unanswered += 1;
    const isAnswered = await this.readInto(link, topics);
    link.unanswered -= 1;
    if (this.link !== link) return;
    if (!isAnswered) {
      this.abandon();
      return;
    }
    if (link.unanswered > 0 || link.isQueued) return;
    this.retry.succeeded();
    this.show('connected');
  }

  private async readInto(
    link: Link,
    topics: readonly Topic[]
  ): Promise<boolean> {
    const read = await this.options.read(topics).catch(() => ({}));
    if (read === null) return false;
    for (const [topic, position] of Object.entries(read))
      if (this.followers.has(topic)) link.positions.set(topic, position);
    return true;
  }

  private leave(topic: Topic): void {
    const followers = (this.followers.get(topic) ?? 1) - 1;
    if (followers > 0) {
      this.followers.set(topic, followers);
      return;
    }
    this.followers.delete(topic);
    this.link?.asked.delete(topic);
    this.link?.positions.delete(topic);
  }

  private abandon(): void {
    this.lose('down');
    if (!this.closed) this.retry.later();
  }

  private lose(status: PubSubStatus): void {
    assert.notEquals(status, 'connected', 'PlacedPubSub: a lost link is gone');
    this.link = null;
    this.show(status);
  }

  private show(status: PubSubStatus): void {
    if (this.shown === status) return;
    this.shown = status;
    assertConsistent(this);
    for (const listener of [...this.listeners]) listener(status);
  }
}
