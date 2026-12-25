import { multiplayerSpaceId } from '@product/game-matchmaking-harness/multiplayer-spaces';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { deviceRowsOf, roomHistorySentTo } from './private-setup-observation';

export async function privateSetupsReaching(
  s: ProductHarness,
  actor: string,
  setups: readonly string[]
): Promise<readonly string[]> {
  const spaceId = await multiplayerSpaceId(s, actor);
  const sent =
    spaceId === null ? '' : await roomHistorySentTo(s, actor, spaceId);
  const rows = await deviceRowsOf(s, actor);
  return setups.filter((setup) => sent.includes(setup) || rows.includes(setup));
}
