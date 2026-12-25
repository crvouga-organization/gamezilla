import { defineSub } from '@product/app-module-shared/manifest';
import { OBSERVATORY_PRIVACY } from './account-privacy';
import { liveSession } from './live-session-query';
import { OBSERVATORY_OPERATIONS } from './observatory-operations';
import { onlineNow } from './online-now-query';
import { OBSERVATORY_TABLES } from './tables';

export const OBSERVATORY_SUB = defineSub({
  name: 'observatory',
  tables: OBSERVATORY_TABLES,
  topicMap: {},
  queries: [onlineNow, liveSession],
  mutations: async () => [...OBSERVATORY_OPERATIONS],
  accountPrivacy: OBSERVATORY_PRIVACY,
});
