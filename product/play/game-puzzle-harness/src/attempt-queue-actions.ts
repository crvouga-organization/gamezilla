import { defineAction } from '@platform/test-runtime-shared/define-action';
import {
  attemptContinuations,
  readAttemptLibrary,
} from '@product/game-puzzle-shared/attempt-library';
import type { AttemptCommand } from '@product/game-puzzle-shared/attempt-types';
import { fireEvent } from '@solidjs/testing-library';
import { selectedPlay } from './attempt-actions';
import { contentClient, recordContentResult } from './content-actions';
import { openContentPlace, openLibraryEntry } from './content-screen-places';
import { contentWait, waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';
import { mountContentExample } from './mount-content-example';

export const playTwoMovesAtOnce = defineAction({
  pool: false,
  name: 'playTwoMovesAtOnce',
  act: async (s: ContentHarness, clientId: string) => {
    const selection = selectedPlay(s, clientId);
    const client = contentClient(s, clientId);
    const view = await mountContentExample(s, clientId);
    try {
      const wait = contentWait(s);
      await openLibraryEntry(
        wait,
        view,
        `content-attempt-${selection.attemptId}`
      );
      await waitForContent(s, () =>
        Promise.resolve(view.queryByTestId('counting-step-one') !== null)
      );
      const step = view.getByTestId<HTMLButtonElement>('counting-step-one');
      fireEvent.click(step);
      s.notices.set('second-move-playable', String(!step.disabled));
      fireEvent.click(step);
      await openContentPlace(wait, view, 'progress');
      await waitForContent(s, () =>
        Promise.resolve(view.queryByText('Completion saved') !== null)
      );
      const library = await readAttemptLibrary(client.db);
      s.notices.set(
        'moves-saved-in-order',
        String(attemptContinuations(library, selection.attemptId).length === 1)
      );
    } finally {
      view.unmount();
    }
  },
});

export const playOnAlone = defineAction({
  pool: false,
  name: 'playOnAlone',
  act: async (s: ContentHarness, clientId: string, command: AttemptCommand) => {
    const { attemptId, positionId: parentId } = selectedPlay(s, clientId);
    const positionId = s.session.ports.createId();
    const name = 'changePuzzleAttempt';
    const args = { attemptId, parentId, positionId, command };
    const change = s.runtime.app.pack.mutationRegistry[name];
    if (change === undefined) throw new Error('Puzzle steps are not offered');
    const result = await contentClient(s, clientId).mutate(change, args);
    recordContentResult(s, clientId, { name, args }, result);
    if (result.ok) s.playSelections.set(clientId, { attemptId, positionId });
  },
});
