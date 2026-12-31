import type { CreateAuthAppDeps } from './create-auth-app-types';
import { IdpRepository } from './idp-repository';

export async function endSessions(
  deps: CreateAuthAppDeps,
  userId: string
): Promise<void> {
  const { clock, createId, secret } = deps;
  const tellDevices = await deps.getSql().transaction(async (tx) => {
    const users = new IdpRepository(tx, clock, createId, secret);
    await users.deleteSessionsForUser(userId);
    return deps.onUserChanged?.(userId, tx);
  });
  await tellDevices?.();
}
