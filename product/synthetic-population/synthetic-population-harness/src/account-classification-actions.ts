import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { openSyntheticGame } from './synthetic-game-actions';

export const openSyntheticPopulationGame = scenarioAction({
  name: 'openSyntheticPopulationGame',
  act: async (s, actor: string, game: string) => {
    await Promise.resolve(openSyntheticGame.act(s, actor, game));
  },
});

export async function accountAutomationShown(
  s: ProductHarness,
  observer: string,
  subject: string
): Promise<boolean> {
  const accountId = await signedInAccountOf(s, subject);
  if (accountId === null) throw new Error('The participant has no account');
  await bringToFront(s, observer);
  return (await actorUi(s, observer))
    .get(`account-automation-${accountId}`)
    .isVisible();
}
