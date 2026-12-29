import type { Topic } from '@platform/pubsub-shared/topic';
import { clientConfigTopic } from '@product/app-config-shared/sync-topics';
import { userTopic } from '@product/app-module-shared/sync';

export function pubsubTopicsForActor(
  actorId: string,
  featureTopics: readonly Topic[]
): [Topic, ...Topic[]] {
  return [userTopic(actorId), clientConfigTopic(), ...featureTopics];
}
