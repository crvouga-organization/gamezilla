import { crash } from '@platform/assert-shared/crash';
import type { Timers } from '@platform/clock-shared/types';
import type { Topic } from '@platform/pubsub-shared/topic';
import type { PositionsByTopic } from '@platform/pubsub-websocket-shared/wire';

export type PositionsSource = {
  readonly read: (topics: readonly Topic[]) => Promise<PositionsByTopic>;
  readonly timers: Pick<Timers, 'setTimeout' | 'clearTimeout'>;
  readonly onFailure: (error: unknown) => void;
};

type Reading = {
  readonly topics: Set<Topic>;
  readonly answer: Promise<PositionsByTopic>;
};

const LONGEST_WAIT_MS = 2_000;
const NOTHING: PositionsByTopic = {};

export class SharedReading {
  private next: Reading | null = null;
  private latest: Promise<PositionsByTopic> = Promise.resolve(NOTHING);

  constructor(
    private readonly source: PositionsSource,
    private readonly gatherForMs: number
  ) {
    crash(gatherForMs > 0, 'a shared reading gathers questions for a while');
  }

  async positionsOf(topics: readonly Topic[]): Promise<PositionsByTopic> {
    if (topics.length === 0) return NOTHING;
    const { answer, topics: asked } = this.next ?? this.plan();
    for (const topic of topics) asked.add(topic);
    const positions = await this.inTime(answer);
    return Object.fromEntries(
      topics.flatMap((topic) => {
        const position = positions[topic];
        return position === undefined ? [] : [[topic, position]];
      })
    );
  }

  private plan(): Reading {
    crash(this.next === null, 'one reading gathers questions at a time');
    const topics = new Set<Topic>();
    const reading = { topics, answer: this.readAfterGathering(topics) };
    this.next = reading;
    this.latest = reading.answer;
    return reading;
  }

  private async readAfterGathering(
    topics: ReadonlySet<Topic>
  ): Promise<PositionsByTopic> {
    const { onFailure, read, timers } = this.source;
    const gathered = new Promise<void>((resolve) => {
      timers.setTimeout(resolve, this.gatherForMs);
    });
    await Promise.all([gathered, this.inTime(this.latest)]);
    crash(this.next?.topics === topics, 'the reading that gathered is asked');
    this.next = null;
    try {
      return await read([...topics]);
    } catch (error) {
      onFailure(error);
      return NOTHING;
    }
  }

  private async inTime(
    answer: Promise<PositionsByTopic>
  ): Promise<PositionsByTopic> {
    const { timers } = this.source;
    const late = Promise.withResolvers<PositionsByTopic>();
    const timer = timers.setTimeout(
      () => late.resolve(NOTHING),
      this.gatherForMs + LONGEST_WAIT_MS
    );
    try {
      return await Promise.race([answer, late.promise]);
    } finally {
      timers.clearTimeout(timer);
    }
  }
}
