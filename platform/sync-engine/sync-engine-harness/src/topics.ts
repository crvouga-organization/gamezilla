import type { Topic } from '@platform/pubsub-shared/topic';

export const NOTES_ALL_TOPIC: Topic = 'user:notes-all';

export function userTopic(actorId: string): Topic {
  return `user:${actorId}`;
}

export function roomTopic(spaceId: string): Topic {
  return `room:${spaceId}`;
}
