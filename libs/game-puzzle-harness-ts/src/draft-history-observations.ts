import { currentSavedContentDraft } from './content-observations';
import { openContentPlace } from './content-screen-places';
import { contentWait } from './content-sync';
import type { ContentHarness } from './content-system';
import {
  controlOffered,
  openDraftEditor,
  REDO_DRAFT_EDIT,
  UNDO_DRAFT_EDIT,
} from './draft-editor-screen';
import { examplePuzzleContent } from './example-app-rules';

export async function draftEditChoices(
  s: ContentHarness,
  clientId: string
): Promise<{ readonly undo: boolean | null; readonly redo: boolean | null }> {
  const { view } = await openDraftEditor(s, clientId);
  try {
    await openContentPlace(contentWait(s), view, 'board');
    return {
      undo: controlOffered(view, UNDO_DRAFT_EDIT),
      redo: controlOffered(view, REDO_DRAFT_EDIT),
    };
  } finally {
    view.unmount();
  }
}

export async function contentDraftHasValidDetails(
  s: ContentHarness,
  clientId: string
): Promise<boolean> {
  const draft = await currentSavedContentDraft(s, clientId);
  return (
    draft !== null &&
    examplePuzzleContent.rules.validateDefinition(draft.definition).valid
  );
}
