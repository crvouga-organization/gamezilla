import { discoveredOnDevice } from '@product/game-puzzle-harness/content-game-reads';
import { titleText } from '@product/game-puzzle-harness/title-text';
import { openSokobanBuilder } from './sokoban-building';
import { devicePlay } from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

export const ALICE = 'alice:phone';
const NEEDS_PLAYTEST = 'Complete a playtest of this board before publication.';

export async function proofShown(s: SokobanHarness): Promise<boolean> {
  const view = await openSokobanBuilder(s, 'publish');
  return (
    view.queryByTestId('content-proof')?.getAttribute('data-proven') === 'true'
  );
}

export function toldToPlaytest(s: SokobanHarness): boolean {
  const result = s.lastResult.get(ALICE);
  return (
    result?.ok === false &&
    result.failures[0]?.code === 'PUZZLE_PUBLICATION_INVALID' &&
    result.failures[0].message === NEEDS_PLAYTEST
  );
}

export async function publicationWaiting(s: SokobanHarness): Promise<boolean> {
  const view = await openSokobanBuilder(s, 'publish');
  return view.queryByTestId('content-publication-pending') !== null;
}

export async function playableBy(
  s: SokobanHarness,
  clientId: string,
  title: string
): Promise<string | null> {
  const edition = (await discoveredOnDevice(s, clientId))
    .filter(
      (entry) => entry.kind === 'puzzle' && titleText(entry.title) === title
    )
    .find((entry) => entry.rules_version === s.content.rulesVersion);
  return edition?.definition ?? null;
}

export async function ordinaryCompletions(
  s: SokobanHarness,
  clientId: string
): Promise<number> {
  const documentId = s.editors.get(ALICE)?.documentId;
  return (await devicePlay(s, clientId)).completions.filter(
    (entry) => entry.puzzle_id === documentId
  ).length;
}
