import { bindDecisions } from '@platform/dmn-shared/registry';
import { BILLING_TABLES } from '@product/billing-shared/tables';
import { accessApplicationLayer } from '@product/permissions-harness/application';
import { accessClientLayer } from '@product/permissions-harness/client-layers';
import { grantKeyOf } from '@product/permissions-shared/capabilities';
import { FIRST_PET } from '@product/permissions-shared/dinosaur';
import { capabilityOf } from '@product/permissions-shared/people';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { ACCESS_REASONS } from '@product/permissions-shared/reasons';
import {
  replayOperation,
  serverEnforcementLayer,
} from '@product/permissions-shared/server';
import { PROFILE_TABLES } from '@product/profile-shared/tables';
import {
  type UpdateProfileAppearanceInput,
  updateProfileAppearanceMutation,
} from '@product/profile-shared/update-profile-appearance-mutation';

const changeAppearance = replayOperation(
  updateProfileAppearanceMutation,
  ({ input }): UpdateProfileAppearanceInput => {
    const key = grantKeyOf(capabilityOf(input));
    if (key === PERMISSION.profileShowBadge) return { showBadge: true };
    if (key === PERMISSION.profileCustomizePet)
      return { pet: { ...FIRST_PET, shared: true } };
    throw new Error(`Unknown profile appearance permission: ${key}`);
  }
);

bindDecisions({
  spec: 'profile-appearance',
  layers: {
    'application decision': accessApplicationLayer(),
    'server enforcement': serverEnforcementLayer({
      tables: [...BILLING_TABLES, ...PROFILE_TABLES],
      reasons: ACCESS_REASONS,
      operationFor: () => changeAppearance,
    }),
    'client gating': accessClientLayer({ tables: BILLING_TABLES }),
  },
});
