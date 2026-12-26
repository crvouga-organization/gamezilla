import { defineAction } from '@platform/test-runtime-shared/define-action';
import { readPuzzlePacksLibrary } from '@product/game-puzzle-shared/puzzle-packs-library';
import { changeBuilderTitle } from './builder-session';
import {
  contentClient,
  createDraftFor,
  currentContentEditor,
  saveContentEditor,
  sendContentMutation,
} from './content-actions';
import { selectPuzzleEditor } from './content-selection';
import { waitForContent } from './content-sync';
import type { ContentHarness } from './content-system';

export async function publishCurrentContent(
  s: ContentHarness,
  clientId: string
): Promise<void> {
  const editor = currentContentEditor(s, clientId);
  await sendContentMutation(s, clientId, 'publishPuzzleContent', {
    documentId: editor.documentId,
    draftId: editor.parentId,
  });
}

export const publishContentDraft = defineAction<ContentHarness, [string]>({
  name: 'publishContentDraft',
  weight: (s) => (s.selectedPuzzles.has('alice:phone') ? 2 : 0),
  args: ['alice:phone'],
  act: async (s: ContentHarness, clientId: string) => {
    await selectPuzzleEditor(s, clientId);
    await publishCurrentContent(s, clientId);
  },
});

export async function publishFixturePuzzle(
  s: ContentHarness,
  title: string
): Promise<void> {
  await createDraftFor(s, 'alice:phone', { title, valid: true });
  const editor = currentContentEditor(s, 'alice:phone');
  s.publishedDrafts.set(title, {
    documentId: editor.documentId,
    draftId: editor.parentId,
  });
  await publishCurrentContent(s, 'alice:phone');
  if (s.lastResult.get('alice:phone')?.ok !== true)
    throw new Error(
      `The fixture publication failed: ${JSON.stringify(s.lastResult.get('alice:phone'))}`
    );
  await waitForContent(s, async () =>
    (
      await readPuzzlePacksLibrary(contentClient(s, 'bob:phone').db)
    ).revisions.some((revision) => revision.id === editor.parentId)
  );
}
export const arrangePublishedContent = defineAction({
  name: 'arrangePublishedContent',
  pool: false,
  act: publishFixturePuzzle,
});

export const reviseContentDraft = defineAction({
  pool: false,
  name: 'reviseContentDraft',
  act: async (s: ContentHarness, title: string) => {
    if (s.builders.has('alice:phone'))
      return changeBuilderTitle(s, 'alice:phone', title);
    await selectPuzzleEditor(s, 'alice:phone');
    const editor = currentContentEditor(s, 'alice:phone');
    editor.body = { ...editor.body, title };
    await saveContentEditor(s, 'alice:phone');
  },
});

export const publishEarlierContent = defineAction({
  pool: false,
  name: 'publishEarlierContent',
  act: async (s: ContentHarness, title: string) => {
    const draft = s.publishedDrafts.get(title);
    if (draft === undefined)
      throw new Error(`No earlier fixture edition: ${title}`);
    await sendContentMutation(s, 'alice:phone', 'publishPuzzleContent', draft);
  },
});

export const publishOtherContentDraft = defineAction({
  pool: false,
  name: 'publishOtherContentDraft',
  act: async (s: ContentHarness) => {
    const source = currentContentEditor(s, 'alice:phone');
    await sendContentMutation(s, 'bob:phone', 'publishPuzzleContent', {
      documentId: source.documentId,
      draftId: source.parentId,
    });
  },
});

export const withdrawContent = defineAction({
  pool: false,
  name: 'withdrawContent',
  act: async (s: ContentHarness, clientId: string, title: string) => {
    const documentId = s.documents.get(title);
    if (documentId === undefined)
      throw new Error(`Unknown fixture puzzle: ${title}`);
    await sendContentMutation(s, clientId, 'withdrawPuzzleContent', {
      documentId,
    });
  },
});

export const PUBLICATION_ACTIONS = [
  publishContentDraft,
  arrangePublishedContent,
  reviseContentDraft,
  publishEarlierContent,
  publishOtherContentDraft,
  withdrawContent,
] as const;
