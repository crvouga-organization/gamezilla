import { bindDecisions } from '@platform/dmn-shared/registry';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  personApplicationLayer,
  personTargetOf,
  seedPerson,
} from '@product/permissions-harness/person-world';
import { DMN_INPUT } from '@product/permissions-shared/people';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import {
  SPACE_ID,
  SPACE_TABLES,
} from '@product/space-server-harness/space-tables';
import { seedPlaceInSpace } from '@product/spaces-harness/space-decision-world';
import { addSpaceUserMutation } from '@product/spaces-shared/add-space-user-mutation';

const invite = replayOperation(addSpaceUserMutation, (c) => ({
  spaceId: SPACE_ID,
  userId: personTargetOf(c.input),
}));

bindDecisions({
  spec: 'space-invite-reach',
  layers: {
    'application decision': personApplicationLayer(() => 'profile'),
    'server enforcement': serverEnforcementLayer({
      tables: [...SPACE_TABLES, ...FRIENDS_TABLES, ...PROFILE_TABLES],
      seed: async (c) => {
        await seedPlaceInSpace({
          ...c,
          input: { ...c.input, [DMN_INPUT.place]: 'host' },
        });
        await seedPerson(c, 'profile');
      },
      operationFor: () => invite,
    }),
  },
});
