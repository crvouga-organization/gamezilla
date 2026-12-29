import type { Topic } from '@platform/pubsub-shared/topic';

const ROOM_TOPIC_PREFIX = 'room:';

export function roomTopic(spaceId: string): Topic {
  return `${ROOM_TOPIC_PREFIX}${spaceId}`;
}

export function spaceOfRoomTopic(topic: Topic): string | null {
  return topic.startsWith(ROOM_TOPIC_PREFIX)
    ? topic.slice(ROOM_TOPIC_PREFIX.length)
    : null;
}

export function spaceRoomTopic(spaceId: string): string {
  return `space:${spaceId}`;
}

export {
  ROOM_ENDED,
  SPACE_ROOM_MODULE_NAME,
} from '@product/app-module-shared/room-schema';
