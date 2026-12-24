import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import { userTopic } from '@product/app-module-shared/sync';
import type { Topic } from '@platform/pubsub-shared/topic';

export function pubsubTopicsForActor(
  actorId: string,
  featureTopics: readonly Topic[]
): Topic[] {
  return [userTopic(actorId), clientConfigTopic(), ...featureTopics];
}
