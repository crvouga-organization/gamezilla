import { bindDecisions } from '@platform/dmn-shared/registry';
import { lockOwners } from '@platform/matchmaking-sql-shared/owner-repository';
import { matchmakingOwners } from '@platform/matchmaking-sql-shared/tables';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { sendFriendRequestMutation } from '@product/friends-shared/send-friend-request-mutation';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  personApplicationLayer,
  personTargetOf,
  seedPerson,
} from '@product/permissions-harness/person-world';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

const sendRequest = replayOperation(sendFriendRequestMutation, (c) => ({
  requestId: 'decision-request',
  toUserId: personTargetOf(c.input),
}));

bindDecisions({
  spec: 'friend-request-reach',
  layers: {
    'application decision': personApplicationLayer(() => 'profile'),
    'server enforcement': serverEnforcementLayer({
      tables: [
        matchmakingOwners,
        ...FRIENDS_TABLES,
        matchmakingOwners,
        ...PROFILE_TABLES,
        ...BILLING_TABLES,
        ...OUTBOX_TABLES,
      ],
      seed: async (c) => {
        await seedPerson(c, 'profile');
        await lockOwners(
          c.db,
          [c.env.actorId, personTargetOf(c.input)],
          new Date(c.nowMs).toISOString()
        );
      },
      operationFor: () => sendRequest,
    }),
  },
});
