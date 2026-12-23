import { defineSubServer } from '@product/sub-shared/server';
import { performActionExecutor } from './perform-action-executor';

export const NOTIFICATIONS_SERVER = defineSubServer({
  name: 'notifications',
  mutationExecutors: [performActionExecutor()],
});
