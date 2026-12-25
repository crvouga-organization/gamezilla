import { SPACE_ID } from '@libs/spaces-harness-ts/space-decision-world';
import { spaceRoomTopic } from '@libs/spaces-shared-ts/space-room-topic';

export { SPACE_ID };
export const SPACE_TOPIC = spaceRoomTopic(SPACE_ID);

export const HOST = 'alice';
export const GUESTS = ['bob', 'carol'] as const;
export const PEOPLE: readonly string[] = [HOST, ...GUESTS];

export function phoneOf(person: string): string {
  return `${person}-phone`;
}
