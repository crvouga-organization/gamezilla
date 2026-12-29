import { defineSub } from '@product/app-module-shared/manifest';
import { PERMISSIONS_PRIVACY } from './account-privacy';
import { consumeQuotaMutation } from './consume-quota-mutation';
import { publishMembershipRules } from './manage-membership-rules';
import { PERMISSIONS_QUERIES, PERMISSIONS_TOPIC_MAP } from './queries';
import { PERMISSIONS_TABLES } from './tables';

export const PERMISSIONS_MUTATIONS = [
  consumeQuotaMutation,
  publishMembershipRules,
] as const;

export const PERMISSIONS_SUB = defineSub({
  name: 'permissions',
  accountPrivacy: PERMISSIONS_PRIVACY,
  tables: PERMISSIONS_TABLES,
  topicMap: PERMISSIONS_TOPIC_MAP,
  sessionQueries: ['permissionQuotaLedger', 'permissionRules'],
  queries: PERMISSIONS_QUERIES,
  mutations: async () => PERMISSIONS_MUTATIONS,
});
