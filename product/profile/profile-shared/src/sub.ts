import { defineSub } from '@product/app-module-shared/manifest';
import { PROFILE_MUTATIONS } from './mutations';
import { PROFILE_PRIVACY } from './profile-privacy';
import { PROFILE_QUERIES } from './queries';
import { PROFILE_TABLES } from './tables';
import { PROFILE_TOPIC_MAP } from './topic-map';

export const PROFILE_SUB = defineSub({
  name: 'profile',
  accountPrivacy: PROFILE_PRIVACY,
  tables: PROFILE_TABLES,
  readsForeign: ['friends_blocks'],
  topicMap: PROFILE_TOPIC_MAP,
  sessionQueries: ['ownProfile', 'ownProfileDetails', 'ownPrivacySettings'],
  queries: PROFILE_QUERIES,
  mutations: async () => PROFILE_MUTATIONS,
});
