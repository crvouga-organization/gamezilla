import { resolveSubject } from '@platform/policy-shared/resolve';

import type { AccessInputs } from '@product/permissions-shared/access-facts';
import { resolveAccessFacts } from '@product/permissions-shared/access-facts';
import { ROLE } from '@product/permissions-shared/permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from '@product/permissions-shared/permission-policy';

const IDENTITY_ROLES = [ROLE.guest, ROLE.account, ROLE.entitled] as const;
type IdentityRole = (typeof IDENTITY_ROLES)[number];

function isIdentityRole(candidate: string): candidate is IdentityRole {
  return IDENTITY_ROLES.some((role) => role === candidate);
}

export function resolveIdentityRole(inputs: AccessInputs): IdentityRole {
  const subject = resolveSubject(
    DEFAULT_PERMISSION_POLICY,
    resolveAccessFacts(inputs)
  );
  return subject.roles.find(isIdentityRole) ?? ROLE.guest;
}
