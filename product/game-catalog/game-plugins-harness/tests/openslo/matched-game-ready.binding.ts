import type { MeasureContext } from '@platform/openslo-shared/registry';
import { bindObjectives } from '@platform/openslo-shared/registry';
import { automaticMatchMs } from '../automatic-match';
import { gamesHeldTo } from '../conformance-world';

async function readyTimes(context: MeasureContext) {
  const games = gamesHeldTo(
    'product/play/specs/matched-game-ready.openslo.yaml'
  );
  if (!games.length)
    throw new Error('No games enrolled for matchmaking readiness');
  const samples = [];
  for (const game of games)
    samples.push({ atMs: context.endMs, value: await automaticMatchMs(game) });
  return { kind: 'samples' as const, samples };
}

bindObjectives({
  spec: 'matched-game-ready',
  measure: { 'matched-game-ready-time': readyTimes },
  nowMs: () => Date.UTC(2026, 9, 2),
});
