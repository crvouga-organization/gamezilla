import type { TopicMap } from '@platform/sync-engine-shared/topic-map';
import { defineSub } from '@product/app-module-shared/manifest';
import { FEEDBACK_PRIVACY } from './account-privacy';
import { FEEDBACK_TABLES } from './tables';

export const FEEDBACK_TOPIC_MAP = {
  bug_reports: { topics: () => [] },
  bug_report_daily_limits: { topics: () => [] },
} satisfies TopicMap;

export const FEEDBACK_SUB = defineSub({
  name: 'feedback',
  accountPrivacy: FEEDBACK_PRIVACY,
  tables: FEEDBACK_TABLES,
  topicMap: FEEDBACK_TOPIC_MAP,
  queries: [],
  mutations: () => Promise.resolve([]),
});
