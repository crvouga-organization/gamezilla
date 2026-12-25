import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import type { CreateAuthAppDeps } from './create-auth-app-types';
import type { IdpUserRow } from './idp-repository';
import { IdpRepository } from './idp-repository';

export async function whileHoldingUser<T extends NonNullable<unknown>>(
  deps: CreateAuthAppDeps,
  userId: string,
  write: (users: IdpRepository, user: IdpUserRow) => Promise<T>
): Promise<T | null> {
  assert.nonEmptyString(userId, 'only a named account can be held');
  return await deps.getSql().transaction(async (tx) => {
    const users = new IdpRepository(tx, deps.clock, deps.createId, deps.secret);
    const user = await users.holdUser(userId);
    return user === null ? null : await write(users, user);
  });
}
