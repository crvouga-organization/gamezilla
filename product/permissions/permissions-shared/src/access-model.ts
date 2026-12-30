import { resolveSubject } from '@platform/policy-shared/resolve';

import type { AccessInputs } from './access-facts';
import { resolveAccessFacts } from './access-facts';
import type { IdentityRole } from './permission-catalog';
import { ROLE } from './permission-catalog';
import { DEFAULT_PERMISSION_POLICY } from './permission-policy';

const IDENTITY_ROLES: readonly IdentityRole[] = [
  ROLE.guest,
  ROLE.account,
  ROLE.entitled,
];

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
