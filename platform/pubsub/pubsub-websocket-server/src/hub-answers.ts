import { type HubSeat, isHubCount } from './hub-seat';

const COUNT_HEADER = 'x-pubsub-hubs';
const WRONG_HUB_STATUS = 421;

export function tellingCount(status: number, seat: HubSeat | null): Response {
  return new Response(null, {
    status,
    ...(seat === null
      ? {}
      : { headers: { [COUNT_HEADER]: String(seat.count) } }),
  });
}

export function wrongHub(seat: HubSeat): Response {
  return tellingCount(WRONG_HUB_STATUS, seat);
}

export function countIn(response: Response): number {
  const count = Number(response.headers.get(COUNT_HEADER) ?? '1');
  return isHubCount(count) ? count : 1;
}

export function isWrongHub(response: Response): boolean {
  return response.status === WRONG_HUB_STATUS;
}
