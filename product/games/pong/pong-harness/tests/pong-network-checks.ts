import type { NetworkWindow } from '@product/game-session-harness/delivery-window';
import {
  challengePongInput,
  impairPongDelivery,
  interruptPongConnection,
  PONG_NETWORK_TARGET,
} from '@product/pong-harness/pong-network-system';

export async function verifyRecovery(
  seed: number,
  window: NetworkWindow,
  missing: 'alice' | 'bob' | 'carol'
) {
  await using run = await PONG_NETWORK_TARGET.open({
    seed,
    fidelity: 'in-process',
    input: null,
    network: null,
    decisions: null,
  });
  await run.apply(impairPongDelivery, window);
  await run.apply(interruptPongConnection, missing);
  await run.apply(challengePongInput);
}
