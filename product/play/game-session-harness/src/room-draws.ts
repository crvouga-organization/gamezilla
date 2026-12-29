import { hostLimit } from '@platform/gherkin-shared/registry';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import type { HarnessRoomNode } from '@product/test-world-harness/composition';
import {
  type ProductHarness,
  productExtra,
} from '@product/test-world-harness/harness';
import { readGameSessionProbe } from './game-session-probe';
import { isTurnHarnessGame } from './harness-game';
import { harnessGameAt } from './harness-game-of';

const queues = new WeakMap<HarnessRoomNode, number[]>();

export function queuedRandom(env: { readonly random: () => number }): {
  readonly random: () => number;
  readonly register: (node: HarnessRoomNode) => void;
} {
  const queue: number[] = [];
  return {
    random: () => queue.shift() ?? env.random(),
    register: (node) => queues.set(node, queue),
  };
}

function queueInProcess(s: ProductHarness, draws: readonly number[]): void {
  const queue = queues.get(s.harness.roomNode);
  if (queue === undefined)
    throw new Error('Room random choice was not injected');
  queue.splice(0, queue.length, ...draws);
}

function runsOnStack(s: ProductHarness): boolean {
  return productExtra(s).http.kind === 'stack';
}

async function chooseOnStack(
  s: ProductHarness,
  player: string,
  draws: readonly number[]
): Promise<void> {
  if (draws.length === 0) return;
  const choose = productExtra(s).chooseRoomDraws;
  const space = (await readSpaceLink(s, player))?.split('/').at(-1);
  if (choose === undefined || space === undefined)
    throw hostLimit("this host cannot choose the stack room's random draws");
  await choose(`space:${space}`, draws);
}

export async function queueRoomDraws(
  s: ProductHarness,
  player: string,
  draws: readonly number[]
): Promise<void> {
  if (runsOnStack(s)) return chooseOnStack(s, player, draws);
  queueInProcess(s, draws);
}

export function queueBotDraw(s: ProductHarness, draw: number): void {
  if (runsOnStack(s))
    throw hostLimit("this host cannot choose what a stack's bot draws");
  queueInProcess(s, [draw]);
}

export async function dealKnownHandsOnStart(
  s: ProductHarness,
  actor: string,
  operation: string
): Promise<void> {
  if (operation !== 'start') return;
  const current = (await readGameSessionProbe(s, actor))?.current;
  if (current === null || current === undefined) return;
  const game = harnessGameAt(s, current.fen);
  const deal = isTurnHarnessGame(game) ? game.fixtures.knownDeal : undefined;
  if (deal !== undefined) await queueRoomDraws(s, actor, deal.draws);
}
