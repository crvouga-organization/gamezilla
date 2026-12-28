import type { Topic } from '@platform/pubsub-shared/topic';

export function roomTopic(spaceId: string): Topic {
  return `room:${spaceId}`;
}

export function spaceRoomTopic(spaceId: string): string {
  return `space:${spaceId}`;
}

export {
  ROOM_ENDED,
  SPACE_ROOM_MODULE_NAME,
} from '@product/app-module-shared/room-schema';
