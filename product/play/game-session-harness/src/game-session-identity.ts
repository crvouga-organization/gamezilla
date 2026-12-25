import { ensureActor } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { deviceMemberIdOf } from '@product/test-world-harness/identity';

export async function readGameSessionIdentity(
  s: ProductHarness,
  actor: string
): Promise<string> {
  await ensureActor(s, actor);
  const person = await deviceMemberIdOf(s, actor);
  if (person === null || person === '')
    throw new Error(`${actor} has no current profile identity`);
  return person;
}
