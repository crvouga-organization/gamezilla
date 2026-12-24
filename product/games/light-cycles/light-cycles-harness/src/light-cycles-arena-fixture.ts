import {
  restoreDeviceSimulation,
  restoreSharedSimulation,
} from '@product/game-session-harness/simulation-fixtures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import type { LightCyclesRiderCount } from '@product/light-cycles-shared/light-cycles-config';
import { lightCyclesPositionCodec } from '@product/light-cycles-shared/light-cycles-position';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';
import { present } from '@platform/assert-shared/present';
import { lightCyclesGameId, lightCyclesLineup } from './light-cycles-lineup';

const CODECS = ([2, 3, 4] as const).map((count: LightCyclesRiderCount) =>
  lightCyclesPositionCodec(count)
);

type Arrange = (saved: LightCyclesState) => LightCyclesState;

function rearranged(position: string, arrange: Arrange): string | null {
  const codec = CODECS.find((each) => each.decode(position) !== null);
  if (codec === undefined) return null;
  return codec.encode(
    arrange(present(codec.decode(position), 'codec.decode(position)'))
  );
}

export async function restoreLightCyclesArena(
  s: ProductHarness,
  arrange: Arrange
): Promise<void> {
  const lineup = lightCyclesLineup(s);
  const fixture = (position: string) => rearranged(position, arrange);
  if (lineup.practice)
    await restoreDeviceSimulation(
      s,
      { actor: lineup.host, gameId: lightCyclesGameId(lineup.count) },
      fixture
    );
  else await restoreSharedSimulation(s, fixture);
}
