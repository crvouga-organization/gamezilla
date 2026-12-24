import type { Topic } from '@platform/pubsub-shared/topic';

export function clientConfigTopic(): Topic {
  return 'system:client_config';
}

export function clientConfigChannels(): Topic[] {
  return [clientConfigTopic()];
}
