import {
  defineSubServer,
  type SubServer,
} from '@product/app-module-shared/server';
import { liveSessionRunner } from './live-session-runner';
import { onlineNowRunner } from './online-now-runner';
import { watchLiveSessionExecutor } from './watch-live-executor';

export function createObservatoryServer(): SubServer {
  return defineSubServer({
    name: 'observatory',
    queryRunners: [onlineNowRunner(), liveSessionRunner()],
    mutationExecutors: [watchLiveSessionExecutor()],
  });
}
