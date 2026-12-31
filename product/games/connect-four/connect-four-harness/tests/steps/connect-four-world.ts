import { connectFourView } from '@product/connect-four-harness/board-reads';
import type { ConnectFourSetup } from '@product/connect-four-harness/connect-four-actions';
import { establishConnectFour } from '@product/connect-four-harness/connect-four-actions';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

export type FourWorld = Pick<HarnessWorld, 's' | 'memo'>;

export async function setupFour(
  w: FourWorld,
  options: ConnectFourSetup = {}
): Promise<void> {
  await w.s.apply(establishConnectFour, options);
  w.memo.set('connect-four-before', await w.s.read(connectFourView));
}

export async function four(w: FourWorld, actor = 'alice') {
  return w.s.read(connectFourView, actor);
}

export type FourView = Awaited<ReturnType<typeof four>>;

export function isFourView(value: unknown): value is FourView {
  return typeof value === 'object' && value !== null && 'board' in value;
}
