import { defineAction } from '@pkgs/harness-root-shared-ts/define-action';
import {
  arrangePublishedSokoban,
  startAttemptByMutation,
} from './sokoban-fixtures';
import { openAttemptOnScreen } from './sokoban-screen';
import type { SokobanHarness } from './sokoban-system';

const BOB = 'bob:phone';
const STARTS = {
  first: JSON.stringify({ format: 1, rows: ['#@$ .*~'] }),
  second: JSON.stringify({ format: 1, rows: ['#@  **~'] }),
} as const;
const EDITION = new WeakMap<SokobanHarness, string>();

const setupSokobanPlay = defineAction({
  name: 'setupSokobanPlay',
  act: async (s: SokobanHarness, start: keyof typeof STARTS) => {
    const revisionId = await arrangePublishedSokoban(s, {
      title: 'Row',
      definition: STARTS[start],
    });
    EDITION.set(s, revisionId);
    const attemptId = await startAttemptByMutation(s, BOB, {
      revisionId,
      packRevisionId: null,
    });
    await openAttemptOnScreen(s, BOB, attemptId);
  },
});

export const SOKOBAN_PLAY_MODEL_ACTIONS = [setupSokobanPlay] as const;
