import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { RoleId } from './catalog';

export class UnknownRoleError extends Error {
  readonly role: RoleId;

  constructor(role: RoleId) {
    assert.nonEmptyString(
      role,
      'unknown role error requires a non-empty role id'
    );
    super(`unknown role: ${role}`);
    this.name = 'UnknownRoleError';
    this.role = role;
  }
}
