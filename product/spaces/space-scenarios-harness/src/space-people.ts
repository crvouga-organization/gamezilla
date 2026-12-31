import { SPACE_ID } from '@product/space-server-harness/space-tables';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';

export { SPACE_ID };
export const SPACE_TOPIC = spaceRoomTopic(SPACE_ID);

export const HOST = 'alice';
export const GUESTS = ['bob', 'carol'] as const;
export const PEOPLE: readonly string[] = [HOST, ...GUESTS];

export function phoneOf(person: string): string {
  return `${person}-phone`;
}
