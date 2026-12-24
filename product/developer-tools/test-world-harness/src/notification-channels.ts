import type { NotificationGate } from '@platform/test-runtime-shared/notification-policy';
import type { PubSub } from '@platform/pubsub-shared/interface';

export const HARNESS_NOTIFICATION_CHANNELS = {
  billingWebhook: 'billing-webhook',
  serverPush: 'server-push',
} as const;

export function gatedPubSub(inner: PubSub, gate: NotificationGate): PubSub {
  return {
    publish: (topic, data) =>
      gate.notify(HARNESS_NOTIFICATION_CHANNELS.serverPush, (route) =>
        route === 'configured' ? inner.publish(topic, data) : undefined
      ),
    subscribe: (topic, handler) => inner.subscribe(topic, handler),
    status: () => inner.status(),
    onStatus: (cb) => inner.onStatus(cb),
    close: () => inner.close(),
  };
}
