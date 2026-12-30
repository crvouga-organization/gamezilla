import { BILLING_TABLES } from '@product/billing-shared/tables';
import { FRIENDS_BLOCK_RELATION } from '@product/friends-shared/block-relation';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import { PROFILE_SUB } from '@product/profile-shared/sub';
import { spacesHarnessSlice } from '@product/spaces-harness/spaces-harness-slice';
import { defineProductSystem } from '@product/test-world-harness/define-product-system';
import { composeHarnessSlices } from '@product/test-world-harness/slices';

export const spacesSystem = defineProductSystem(
  composeHarnessSlices('spaces', [
    { name: 'profile', sub: PROFILE_SUB },
    spacesHarnessSlice({
      games: [],
      clients: [],
      blocks: FRIENDS_BLOCK_RELATION,
    }),
    {
      name: 'friends',
      sub: {
        ...FRIENDS_SUB,
        queries: FRIENDS_SUB.queries.filter((query) =>
          FRIENDS_SUB.sessionQueries?.includes(query.name)
        ),
      },
    },
    {
      name: 'billing',
      sub: {
        name: 'billing',
        tables: BILLING_TABLES,
        queries: [],
        topicMap: {},
        mutations: async () => [],
      },
    },
  ])
);
