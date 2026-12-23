import { BILLING_TABLES } from '@product/billing-shared/tables';
import { acceptFriendRequestMutation } from '@product/friends-shared/accept-friend-request-mutation';
import { cancelFriendRequestMutation } from '@product/friends-shared/cancel-friend-request-mutation';
import { declineFriendRequestMutation } from '@product/friends-shared/decline-friend-request-mutation';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import { scopedApplicationLayer } from '@product/permissions-harness/application';
import type { FriendRequestScope } from '@product/permissions-shared/access-scope';
import type { CaseInput } from '@product/permissions-shared/people';
import {
  capabilityOf,
  identityFor,
  personOf,
} from '@product/permissions-shared/people';
import type {
  ServerCase,
  ServerOperation,
} from '@product/permissions-shared/server';
import {
  allOperations,
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { bindDecisions } from '@platform/dmn-shared/registry';
import { OUTBOX_TABLES } from '@platform/outbox-shared/tables';
import sql from '@platform/sql-shared/sql';

const REQUEST_ID = 'decision-request';

const SEEDED_AT = '2026-09-19T08:00:00.000Z';

function requestOf(input: CaseInput): FriendRequestScope {
  const me = identityFor(personOf(input)).actorId;
  const part = input['their part in the request'];
  if (part === 'sent it') return { fromUserId: me, toUserId: 'friend-to-be' };
  if (part === 'received it') return { fromUserId: 'asker', toUserId: me };
  return { fromUserId: 'asker', toUserId: 'friend-to-be' };
}

async function seedRequest(c: ServerCase): Promise<void> {
  const request = requestOf(c.input);
  await c.db.run(sql`
    INSERT INTO friends_requests (
      id, from_user_id, to_user_id, status, message, responded_at,
      created_at, updated_at, deleted_at
    ) VALUES (
      ${REQUEST_ID}, ${request.fromUserId}, ${request.toUserId}, ${'pending'},
      ${null}, ${null}, ${SEEDED_AT}, ${SEEDED_AT}, ${null}
    )
  `);
}

const args = () => ({ requestId: REQUEST_ID });

const OPERATIONS: Readonly<Record<string, ServerOperation>> = {
  'cancel a friend request': replayOperation(cancelFriendRequestMutation, args),
  'answer a friend request': allOperations([
    replayOperation(acceptFriendRequestMutation, args),
    replayOperation(declineFriendRequestMutation, args),
  ]),
};

bindDecisions({
  spec: 'friend-request-roles',
  layers: {
    'application decision': scopedApplicationLayer((input) => ({
      friendRequest: requestOf(input),
    })),
    'server enforcement': serverEnforcementLayer({
      tables: [...FRIENDS_TABLES, ...BILLING_TABLES, ...OUTBOX_TABLES],
      seed: seedRequest,
      operationFor: (input) => OPERATIONS[capabilityOf(input)] ?? null,
    }),
  },
});
