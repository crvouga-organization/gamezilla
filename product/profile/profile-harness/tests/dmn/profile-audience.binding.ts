import { bindDecisions } from '@platform/dmn-shared/registry';
import sql from '@platform/sql-shared/sql';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { userProfileViewRunner } from '@product/friends-server/social-profile-runners';
import { FRIENDS_TABLES } from '@product/friends-shared/tables';
import {
  personApplicationLayer,
  personTargetOf,
  profileSectionOf,
  seedPerson,
} from '@product/permissions-harness/person-world';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import type { CaseInput } from '@product/permissions-shared/people';
import { capabilityOf } from '@product/permissions-shared/people';
import {
  type AppGrantKey,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import type { ServerOperation } from '@product/permissions-shared/server';
import {
  OperationRefused,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import type { UserProfileViewResult } from '@product/profile-shared/social-result-queries';
import { PROFILE_TABLES } from '@product/profile-shared/tables';

type Flag = keyof Pick<
  UserProfileViewResult,
  | 'canViewProfile'
  | 'canViewActivity'
  | 'canViewFriends'
  | 'canViewMatches'
  | 'canViewStats'
  | 'canViewPresence'
>;

const FLAG_OF: ReadonlyMap<AppGrantKey, Flag> = new Map([
  [PERMISSION.profileView, 'canViewProfile'],
  [PERMISSION.profileViewActivity, 'canViewActivity'],
  [PERMISSION.profileViewFriends, 'canViewFriends'],
  [PERMISSION.profileViewMatches, 'canViewMatches'],
  [PERMISSION.profileViewStats, 'canViewStats'],
  [PERMISSION.profileViewPresence, 'canViewPresence'],
]);

function flagOf(input: CaseInput): Flag {
  const flag = FLAG_OF.get(grantKeyOf(capabilityOf(input)));
  if (flag === undefined) throw new Error('conformance: not a profile part');
  return flag;
}

const viewProfile: ServerOperation = async (c) => {
  const view = await userProfileViewRunner.run(
    {
      db: {
        query: (query) => c.db.query(sql<Record<string, unknown>>`${query}`),
      },
      env: c.env,
    },
    { userId: personTargetOf(c.input) }
  );
  if (!('userId' in view) || view[flagOf(c.input)] !== true) {
    throw new OperationRefused('the profile hides this part');
  }
};

bindDecisions({
  spec: 'profile-audience',
  layers: {
    'application decision': personApplicationLayer(profileSectionOf),
    'server enforcement': serverEnforcementLayer({
      tables: [...PROFILE_TABLES, ...FRIENDS_TABLES, ...BILLING_TABLES],
      seed: (c) => seedPerson(c, profileSectionOf(c.input)),
      operationFor: () => viewProfile,
    }),
  },
});
