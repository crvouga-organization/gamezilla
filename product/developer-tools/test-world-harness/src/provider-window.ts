import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import { pollUntil } from './actor-ui';
import type { ProductHarness } from './harness';

const WAIT_MS = 15_000;

export async function isProviderWindowOpen(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const actor = s.actors.get(actorId);
  return actor === undefined
    ? s.harness.browser(actorId).tab() !== null
    : await actor.externalPage.isOpen();
}

export async function providerWindowOpened(
  s: ProductHarness,
  actorId: string,
  provider: OauthProviderId
): Promise<void> {
  await pollUntil(
    s,
    async () => ((await isProviderWindowOpen(s, actorId)) ? true : null),
    { maxMs: WAIT_MS, description: `the ${provider} window` }
  );
}
