import { defineAction } from '@platform/test-runtime-shared/define-action';
import { contentBody } from '@product/game-puzzle-shared/content-types';
import {
  readPuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { fireEvent } from '@solidjs/testing-library';
import { openBuilderDetails } from './builder-session';
import { contentClient } from './content-actions';
import { openLibraryEntry } from './content-screen-places';
import { contentWait, waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';
import { mountContentExample } from './mount-content-example';

export const createContentThroughScreen = defineAction<
  ContentHarness,
  [string, string]
>({
  name: 'createContentThroughScreen',
  sample: (s) => () => ['alice:phone', 'Hill ' + String(s.documents.size)],
  act: async (s: ContentHarness, clientId: string, title: string) => {
    const view = await mountContentExample(s, clientId);
    try {
      await openLibraryEntry(contentWait(s), view, 'content-create-puzzle');
      await openBuilderDetails(s, view);
      fireEvent.input(view.getByLabelText('Title'), {
        target: { value: title },
      });
      const db = contentClient(s, clientId).db;
      await waitForContent(s, async () =>
        (await readPuzzlePacksLibrary(db)).drafts.some(
          (draft) => storedText(draft.title) === title
        )
      );
      const library = await readPuzzlePacksLibrary(db);
      const doc = library.documents.find(
        (entry) =>
          storedText(workingContentDraft(library, entry.id)?.title) === title
      );
      if (doc === undefined)
        throw new Error('The shared builder did not keep its draft');
      const draft = workingContentDraft(library, doc.id);
      if (draft === null)
        throw new Error('The shared builder has no working copy');
      s.documents.set(title, doc.id);
      s.selectedPuzzles.set(clientId, doc.id);
      s.editors.set(clientId, {
        documentId: doc.id,
        parentId: draft.id,
        body: contentBody(draft),
      });
    } finally {
      view.unmount();
    }
  },
});
