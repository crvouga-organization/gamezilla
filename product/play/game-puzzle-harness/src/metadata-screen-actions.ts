import { defineAction } from '@platform/test-runtime-shared/define-action';
import { contentBody } from '@product/game-puzzle-shared/content-types';
import {
  readPuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { fireEvent } from '@solidjs/testing-library';
import {
  builderField,
  openBuilder,
  openBuilderDetails,
  settleBuilder,
} from './builder-session';
import { contentClient, currentContentEditor } from './content-actions';
import { waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';

export const saveMetadataThroughScreen = defineAction({
  pool: false,
  name: 'saveMetadataThroughScreen',
  act: async (s: ContentHarness, clientId: string) => {
    const editor = currentContentEditor(s, clientId);
    const view = await openBuilder(s, clientId, editor.documentId);
    await openBuilderDetails(s, view);
    fireEvent.input(builderField(view, 'Title'), {
      target: { value: editor.body.title },
    });
    fireEvent.input(builderField(view, 'Description'), {
      target: { value: editor.body.description },
    });
    fireEvent.click(
      await view.findByTestId(`content-difficulty-${editor.body.difficulty}`)
    );
    const db = contentClient(s, clientId).db;
    try {
      await waitForContent(s, async () => {
        const draft = workingContentDraft(
          await readPuzzlePacksLibrary(db),
          editor.documentId
        );
        return (
          draft !== null &&
          JSON.stringify(contentBody(draft)) === JSON.stringify(editor.body)
        );
      });
    } catch (cause) {
      throw new Error(
        `Shared draft autosave did not settle: ${JSON.stringify({ expected: editor.body, library: await readPuzzlePacksLibrary(db), lastResult: s.lastResult.get(clientId), screen: view.container.textContent })}`,
        { cause }
      );
    }
    await settleBuilder(s, clientId);
  },
});
