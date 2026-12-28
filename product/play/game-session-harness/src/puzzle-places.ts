import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, pollUntil } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

const WAIT_MS = 15_000;

export async function isPuzzleSetupShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return (await actorUi(s, actorId)).get(Handles.puzzleFeedSetup).isVisible();
}

export async function leavePuzzleBoard(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  const ui = await actorUi(s, actorId);
  if (await ui.get(Handles.puzzleFeedSetup).isVisible()) return;
  if (await ui.get(Handles.puzzleFeedPlayScreen).isVisible()) {
    await ui.get(Handles.navBack).tap({ timeoutMs: WAIT_MS });
    await s.session.waitForIdle();
  }
}

export async function showPuzzleSetup(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  await leavePuzzleBoard(s, actorId);
  const ui = await actorUi(s, actorId);
  const settings = ui.get(Handles.gameChoice('puzzle'));
  if (await settings.isVisible()) await settings.tap({ timeoutMs: WAIT_MS });
  await ui.get(Handles.puzzleFeedSetup).expect.visible({ timeoutMs: WAIT_MS });
}

export async function showMorePuzzleSettings(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  const ui = await actorUi(s, actorId);
  if (!(await ui.get('puzzle-advance').isVisible()))
    await ui.get('puzzle-more-settings').tap({ timeoutMs: WAIT_MS });
}

export async function choosePuzzleSetting(
  s: ProductHarness,
  actorId: string,
  setting: { readonly field: string; readonly answer: string }
): Promise<void> {
  const ui = await actorUi(s, actorId);
  const answer = ui.get(setting.answer);
  if (!(await answer.isVisible()))
    await ui.get(setting.field).tap({ timeoutMs: WAIT_MS });
  await answer.tap({ timeoutMs: WAIT_MS });
}

export async function requestPuzzleStart(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const start = ui.get(Handles.puzzleFeedStart);
  const play = ui.get(Handles.puzzleFeedPlayScreen);
  const ready = await pollUntil(
    s,
    async () => {
      if (await play.isVisible()) return 'done';
      const stage = await ui
        .get(Handles.puzzleFeedSetup)
        .attribute('data-stage');
      if (stage === 'offline')
        return (await start.isVisible()) ? 'defer' : 'done';
      if (stage !== null && stage !== 'ready' && stage !== 'loading')
        return 'done';
      return (await start.isVisible()) &&
        (await start.attribute('disabled')) === null
        ? 'ready'
        : null;
    },
    { maxMs: WAIT_MS, description: 'puzzles ready to start' }
  );
  if (ready === 'done') return false;
  await start.tap({ timeoutMs: WAIT_MS });
  return ready === 'ready';
}

export async function startPuzzles(
  s: ProductHarness,
  actorId: string
): Promise<void> {
  if (!(await requestPuzzleStart(s, actorId))) return;
  const ui = await actorUi(s, actorId);
  await ui
    .get(Handles.puzzleFeedPlayScreen)
    .expect.visible({ timeoutMs: WAIT_MS });
}
