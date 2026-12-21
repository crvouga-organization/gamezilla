import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { RoleId } from './catalog';

export class RoleCycleError extends Error {
  readonly roles: readonly RoleId[];

  constructor(roles: readonly RoleId[]) {
    assert.nonEmptyArray(
      roles,
      'role cycle error requires at least one role in the cycle'
    );
    super(`role grants form a cycle: ${roles.join(' -> ')}`);
    this.name = 'RoleCycleError';
    this.roles = roles;
  }
}
