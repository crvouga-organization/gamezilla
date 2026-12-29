import { crash } from '@platform/assert-shared/crash';
import type { Logger } from '@platform/logger-shared/logger';
import type { Topic } from '@platform/pubsub-shared/topic';
import { countIn, tellingCount } from './hub-answers';
import { type HubNamespace, hubAt } from './hub-ring';
import {
  type HubSeat,
  hubIndexOf,
  hubsAmong,
  isHubCount,
  MAX_HUBS,
  olderHalf,
  seated,
  seatIn,
} from './hub-seat';

export const HUB_RING_PATH = '/ring';
export const HUB_CROWDED_AT = 10_000;
const ASKS_FOR_ROOM_EVERY = 100;
const COUNT_KEY = 'hub-ring-count';

export type HubRingConfig = {
  readonly hubs: HubNamespace;
  readonly crowdedAt?: number;
};

type RingSeatArgs = HubRingConfig & {
  readonly storage: {
    get(key: string): Promise<unknown>;
    put(entries: Record<string, unknown>): Promise<void>;
  };
  readonly logger: Logger;
  readonly connections: () => Promise<number>;
  readonly letGo: (staysHere: (home: Topic) => boolean) => Promise<void>;
};

const RING_REQUESTS = { makeRoom: 'POST', haveGrown: 'PUT' } as const;

function ringRequest(kind: keyof typeof RING_REQUESTS, seat: HubSeat): Request {
  return seated(
    new Request(`https://pubsub-hub${HUB_RING_PATH}`, {
      method: RING_REQUESTS[kind],
    }),
    seat
  );
}

export class RingSeat {
  private known: Promise<number> | null = null;
  private latest = 1;
  private written = 1;

  constructor(private readonly args: RingSeatArgs) {}

  async take(request: Request): Promise<HubSeat | null> {
    const told = seatIn(request);
    if (told === null) return null;
    if (told.count > (await this.count())) await this.grownTo(told);
    return this.rightNow(told);
  }

  rightNow({ index, count }: HubSeat): HubSeat {
    return { index, count: Math.max(count, this.latest) };
  }

  async withRoom(seat: HubSeat): Promise<HubSeat> {
    const { connections, crowdedAt = HUB_CROWDED_AT } = this.args;
    const over = (await connections()) - crowdedAt;
    if (over < 0 || over % ASKS_FOR_ROOM_EVERY !== 0) return seat;
    const { index } = seat;
    if (index === 0) return { index, count: await this.double(seat.count) };
    return { index, count: await this.askForRoom(seat) };
  }

  async answer(request: Request): Promise<Response> {
    const told = seatIn(request);
    const seat = await this.take(request);
    if (told === null || seat === null)
      return new Response(null, { status: 400 });
    if (seat.index !== 0 || request.method !== RING_REQUESTS.makeRoom)
      return tellingCount(204, seat);
    const count = await this.double(told.count);
    return tellingCount(204, { index: 0, count });
  }

  private async askForRoom({ index, count }: HubSeat): Promise<number> {
    try {
      const told = countIn(await this.ask(0, 'makeRoom', count));
      if (told > (await this.count()))
        await this.grownTo({ index, count: told });
    } catch (error) {
      this.args.logger.warn('a crowded hub could not ask for room', { error });
    }
    return await this.count();
  }

  private async ask(
    index: number,
    kind: keyof typeof RING_REQUESTS,
    count: number
  ): Promise<Response> {
    const answer = await hubAt(this.args.hubs, index).fetch(
      ringRequest(kind, { index, count })
    );
    if (!answer.ok)
      throw new Error(`a hub of the ring answered ${String(answer.status)}`);
    return answer;
  }

  private count(): Promise<number> {
    crash(isHubCount(this.latest), 'a hub knows how many hubs there are');
    this.known ??= this.args.storage.get(COUNT_KEY).then(
      (stored) => {
        if (typeof stored === 'number' && isHubCount(stored))
          this.latest = Math.max(this.latest, stored);
        return this.latest;
      },
      (error: unknown) => {
        this.known = null;
        throw error;
      }
    );
    return this.known;
  }

  private async double(from: number): Promise<number> {
    const count = await this.count();
    if (count !== from || count * 2 > MAX_HUBS) return count;
    await this.grownTo({ index: 0, count: count * 2 });
    await this.tellOthers(count, count * 2);
    return this.latest;
  }

  private async tellOthers(before: number, count: number): Promise<void> {
    const [, ...others] = hubsAmong(before);
    await Promise.allSettled(
      others.map((index) => this.ask(index, 'haveGrown', count))
    );
  }

  private async grownTo({ index, count }: HubSeat): Promise<void> {
    crash(isHubCount(count) && index < count, 'a hub grows with its ring', {
      index,
      count,
    });
    if (index !== 0) await this.ask(olderHalf(index), 'haveGrown', count);
    this.written = Math.max(this.written, count);
    await this.args.storage.put({ [COUNT_KEY]: this.written });
    this.latest = Math.max(this.latest, count);
    this.known = Promise.resolve(this.latest);
    await this.args.letGo((home) => hubIndexOf(home, this.latest) === index);
  }
}
