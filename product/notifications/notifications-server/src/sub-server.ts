import type { SubServer } from '@product/app-module-shared/server';
import { defineSubServer } from '@product/app-module-shared/server';
import {
  createPushConsumer,
  type PushDelivery,
} from '@product/notifications-push-server/push-consumer';
import { createPushSetupRunner } from '@product/notifications-push-server/push-setup-runner';
import { performActionExecutor } from './perform-action-executor';

export function createNotificationsServer(
  push: PushDelivery | null
): SubServer {
  return defineSubServer({
    name: 'notifications',
    mutationExecutors: [performActionExecutor()],
    queryRunners: [createPushSetupRunner(push?.sender ?? null)],
    registerOutbox: (registry) => {
      registry.register(createPushConsumer(push));
    },
  });
}
