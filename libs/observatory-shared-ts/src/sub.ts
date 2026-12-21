import { defineSub } from '@libs/sub-shared-ts/manifest';
import { OBSERVATORY_PRIVACY } from './account-privacy';
import { liveSession } from './live-session-query';
import { myLiveWatches, OBSERVATORY_TOPIC_MAP } from './live-watch-query';
import { OBSERVATORY_OPERATIONS } from './observatory-operations';
import { onlineNow } from './online-now-query';
import { OBSERVATORY_TABLES } from './tables';

export const OBSERVATORY_SUB = defineSub({
  name: 'observatory',
  tables: OBSERVATORY_TABLES,
  topicMap: OBSERVATORY_TOPIC_MAP,
  queries: [myLiveWatches, onlineNow, liveSession],
  sessionQueries: ['myLiveWatches'],
  mutations: () =>
    new Promise((resolve) => {
      resolve([...OBSERVATORY_OPERATIONS]);
    }),
  accountPrivacy: OBSERVATORY_PRIVACY,
});
