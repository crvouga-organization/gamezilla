import { multiplayerSpaceControl } from '@product/game-matchmaking-shared/multiplayer-device-control';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  bringToFront,
  nodeText,
} from '@product/test-world-harness/observations';

export async function multiplayerDeviceControl(
  s: ProductHarness,
  actor: string,
  spaceId: string
): Promise<{ clientId: string; token: string } | undefined> {
  await bringToFront(s, actor);
  const text = await nodeText(s, actor, ['space-device-control-proofs']);
  if (!text) return undefined;
  const controls: unknown = JSON.parse(text);
  if (!Array.isArray(controls))
    throw new Error('Expected local device controls');
  const control = controls.find(
    (value: unknown) =>
      typeof value === 'object' &&
      value !== null &&
      'spaceId' in value &&
      value.spaceId === spaceId
  );
  if (control === undefined) return undefined;
  return multiplayerSpaceControl.parse(control);
}
