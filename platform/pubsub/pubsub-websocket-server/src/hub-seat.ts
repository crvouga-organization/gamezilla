import { crash } from '@platform/assert-shared/crash';
import type { Topic } from '@platform/pubsub-shared/topic';
import { PUBSUB_HUB_NAME } from './hub-http';

export type HubSeat = { readonly index: number; readonly count: number };

export const MAX_HUBS = 1_024;
export const RING_SIZES = Math.log2(MAX_HUBS) + 1;
const SEAT_HEADER = 'x-pubsub-hub';
const EVERY_HUB = Array.from({ length: MAX_HUBS }, (_, index) => index);

export function isHubCount(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_HUBS &&
    (value & (value - 1)) === 0
  );
}

export function hubIndexOf(home: Topic, count: number): number {
  crash(isHubCount(count), 'the number of hubs is a power of two', { count });
  let hash = 0x811c9dc5;
  for (let at = 0; at < home.length; at += 1)
    hash = Math.imul(hash ^ home.charCodeAt(at), 0x01000193);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) & (count - 1);
}

export function hubsAmong(count: number): readonly number[] {
  crash(isHubCount(count), 'the number of hubs is a power of two', { count });
  return EVERY_HUB.slice(0, count);
}

export function olderHalf(index: number): number {
  crash(index > 0 && index < MAX_HUBS, 'only a later hub has an older half', {
    index,
  });
  return index - 2 ** (31 - Math.clz32(index));
}

export function hubNameAt(index: number): string {
  crash(index >= 0 && index < MAX_HUBS, 'a hub outside the ring', { index });
  return index === 0 ? PUBSUB_HUB_NAME : `${PUBSUB_HUB_NAME}-${String(index)}`;
}

export function seated(request: Request, seat: HubSeat | null): Request {
  const headers = new Headers(request.headers);
  if (seat === null) headers.delete(SEAT_HEADER);
  else headers.set(SEAT_HEADER, `${String(seat.index)}/${String(seat.count)}`);
  return new Request(request, { headers });
}

export function seatIn(request: Request): HubSeat | null {
  const [index, count, ...rest] = (request.headers.get(SEAT_HEADER) ?? '')
    .split('/')
    .map(Number);
  if (index === undefined || count === undefined || rest.length > 0)
    return null;
  if (!isHubCount(count) || !Number.isInteger(index)) return null;
  return index >= 0 && index < count ? { index, count } : null;
}
