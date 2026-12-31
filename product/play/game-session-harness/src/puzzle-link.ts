import {
  puzzleIdOfLink,
  puzzleLink,
  puzzleLinkPathOf,
} from '@product/game-puzzle-shared/puzzle-link';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { reachPuzzleCommand } from './puzzle-screen-shared';
import { readSharedTexts } from './shared-result';

const WAIT_MS = 15_000;
const POLL_MS = 100;

function clipboardOf(s: ProductHarness, actorId: string) {
  const actor = s.actors.get(actorId);
  if (actor === undefined)
    throw new Error(`Missing clipboard device: ${actorId}`);
  return actor.device;
}

export function puzzleLinkTo(puzzleId: string): string {
  return puzzleLink(null, puzzleId);
}

export async function readCopiedText(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return (await clipboardOf(s, actorId).clipboardWrites()).at(-1) ?? null;
}

export async function readSharedPuzzleLink(
  s: ProductHarness,
  actorId: string
): Promise<{ readonly link: string; readonly puzzleId: string } | null> {
  const link = await readCopiedText(s, actorId);
  if (link === null) return null;
  const puzzleId = puzzleIdOfLink(link);
  return puzzleId === null ? null : { link, puzzleId };
}

export const sharePuzzleLink = scenarioAction({
  name: 'sharePuzzleLink',
  act: async (s, actorId: string) => {
    const before = (await readSharedTexts(s, actorId)).length;
    const ui = await actorUi(s, actorId);
    const share = await reachPuzzleCommand(ui, Handles.puzzleFeedShareLink);
    await share.tap({ timeoutMs: WAIT_MS });
    await pollUntil(
      s,
      async () =>
        (await readSharedTexts(s, actorId)).length > before ? true : null,
      { maxMs: WAIT_MS, stepMs: POLL_MS, description: 'puzzle link shared' }
    );
  },
});

export const openPuzzleLink = scenarioAction({
  name: 'openPuzzleLink',
  act: async (s, actorId: string, link: string) => {
    const path = puzzleLinkPathOf(link);
    if (path === null) throw new Error(`not a puzzle link: ${link}`);
    await ensureActor(s, actorId);
    const actor = s.actors.get(actorId);
    if (actor === undefined) throw new Error(`${actorId} has no device`);
    await actor.openLink(path);
    await s.session.waitForIdle();
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.bootLoading).expect.hidden({ timeoutMs: WAIT_MS });
  },
});

export async function isPuzzleLinkUnavailableVisible(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return ui.get(Handles.puzzleFeedLinkUnavailable).isVisible();
}

export const PUZZLE_LINK_ACTIONS = [sharePuzzleLink, openPuzzleLink];
