import { spacePresenceDiagnostics } from '@product/spaces-harness/space-screen-read';
import { joinOffered } from '@product/spaces-harness/spaces-ui-reads';
import type { Actor } from '@product/test-world-harness/parameter-types';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

export async function expectJoinOffered(
  w: HarnessWorld,
  actor: Actor,
  maxMs: number
): Promise<void> {
  try {
    await w.s.until((s) => joinOffered(s, actor), { maxMs });
  } catch (error) {
    const detail = await w.s.read(spacePresenceDiagnostics);
    throw new Error(`${String(error)}; ${detail}`, { cause: error });
  }
}
