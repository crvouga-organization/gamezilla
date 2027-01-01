import { matchRoomTopic } from '@product/game-matchmaking-shared/match-room';
import { multiplayerSpaceControl } from '@product/game-matchmaking-shared/multiplayer-device-control';
import { readMatchSeatControls } from '@product/game-matchmaking-shared/simulation-execution';
import {
  STANDALONE_CONTROL_CLIENT_ID_KEY,
  STANDALONE_CONTROL_TOKEN_KEY,
  standaloneControlKey,
} from '@product/game-matchmaking-shared/standalone-control-keys';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { playerIdOf } from '@product/test-world-harness/identity';
import {
  bringToFront,
  nodeText,
} from '@product/test-world-harness/observations';

export async function matchSeatController(
  s: ProductHarness,
  actor: string,
  gameId: string
) {
  const ownerId = await playerIdOf(s, actor);
  if (ownerId === null) return undefined;
  const room = await s.harness.roomNode.services.read(matchRoomTopic(gameId));
  const seat = readMatchSeatControls(room)[ownerId];
  if (!seat) return undefined;
  return { clientId: seat.clientId, epoch: seat.epoch };
}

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

export async function standaloneDeviceControl(
  s: ProductHarness,
  actor: string
): Promise<{ clientId: string; token: string } | undefined> {
  const ownerId = await playerIdOf(s, actor);
  if (ownerId === null) return undefined;
  const client = await s.harness.client(actor);
  const raw = await client.kv.get(await standaloneControlKey(ownerId));
  if (raw === null) return undefined;
  return multiplayerSpaceControl.parse({
    clientId: raw[STANDALONE_CONTROL_CLIENT_ID_KEY],
    token: raw[STANDALONE_CONTROL_TOKEN_KEY],
  });
}
