import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { readPuzzleHelp } from './puzzle-probe';
import { POLL_MS, WAIT_MS } from './puzzle-screen-shared';

const ASSISTANT = 'puzzle-assistant';

export async function readPuzzleIdeaShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const seen = await ui
    .get(ASSISTANT)
    .attribute('data-observation')
    .catch(() => null);
  return seen === 'idea';
}

export async function pressToFirstHint(
  s: ProductHarness,
  actorId: string,
  press: () => Promise<void>
): Promise<void> {
  const told = await readPuzzleIdeaShown(s, actorId);
  await press();
  const answer = await pollUntil(
    s,
    async () => {
      if ((await readPuzzleHelp(s, actorId)) === 'highlight') return 'piece';
      return !told && (await readPuzzleIdeaShown(s, actorId)) ? 'idea' : null;
    },
    { maxMs: WAIT_MS, stepMs: POLL_MS, description: 'the first hint' }
  );
  if (answer === 'idea') await press();
}
