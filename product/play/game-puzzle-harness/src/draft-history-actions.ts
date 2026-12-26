import { defineAction } from '@platform/test-runtime-shared/define-action';
import { decodePackDefinition } from '@product/game-puzzle-shared/puzzle-pack';
import {
  type PuzzlePacksLibrary,
  readPuzzlePacksLibrary,
  workingContentDraft,
} from '@product/game-puzzle-shared/puzzle-packs-library';
import { storedText } from '@product/moderation-shared/user-written';
import { fireEvent } from '@solidjs/testing-library';
import { builderField, openBuilderDetails } from './builder-session';
import { contentClient } from './content-actions';
import {
  type ContentScreenPlace,
  openContentPlace,
} from './content-screen-places';
import { contentWait } from './content-sync';
import type { ContentHarness } from './content-system';
import {
  controlOffered,
  type DraftEditorView,
  followWorkingDraft,
  openDraftEditor,
  REDO_DRAFT_EDIT,
  UNDO_DRAFT_EDIT,
  waitForEditorAt,
  workingDraftOn,
} from './draft-editor-screen';
import { movePackRowUp } from './puzzle-pack-row-menu';

type Editing = {
  readonly s: ContentHarness;
  readonly clientId: string;
  readonly view: DraftEditorView;
  readonly documentId: string;
};

async function inDraftEditor(
  s: ContentHarness,
  clientId: string,
  work: (editing: Editing) => Promise<void>
): Promise<void> {
  const { view, documentId } = await openDraftEditor(s, clientId);
  try {
    await work({ s, clientId, view, documentId });
  } finally {
    view.unmount();
  }
  await followWorkingDraft(s, clientId, documentId);
}

function settle(
  editing: Editing,
  accept: Parameters<typeof waitForEditorAt>[3]
): Promise<void> {
  return waitForEditorAt(editing.s, editing, editing.documentId, accept);
}

function show(editing: Editing, place: ContentScreenPlace): Promise<void> {
  return openContentPlace(contentWait(editing.s), editing.view, place);
}

async function typeTitle(editing: Editing, title: string): Promise<void> {
  await openBuilderDetails(editing.s, editing.view);
  fireEvent.input(builderField(editing.view, 'Title'), {
    target: { value: title },
  });
  await settle(editing, (draft) => storedText(draft.title) === title);
}

async function typeDetails(editing: Editing, valid: boolean): Promise<void> {
  const definition = valid ? 'target:2' : 'target:';
  await show(editing, 'board');
  fireEvent.input(editing.view.getByLabelText('Target'), {
    target: { value: definition.slice(7) },
  });
  await settle(editing, (draft) => draft.definition === definition);
}

const MAX_PACK_MOVES = 256;

function packItemTitle(library: PuzzlePacksLibrary, puzzleId: string): string {
  return storedText(workingContentDraft(library, puzzleId)?.title) ?? '';
}

async function packOrder(
  editing: Editing
): Promise<readonly { readonly id: string; readonly title: string }[]> {
  const library = await readPuzzlePacksLibrary(
    contentClient(editing.s, editing.clientId).db
  );
  const draft = workingContentDraft(library, editing.documentId);
  return (decodePackDefinition(draft?.definition ?? '')?.items ?? []).map(
    (item) => ({
      id: item.puzzleId,
      title: packItemTitle(library, item.puzzleId),
    })
  );
}

async function moveUp(editing: Editing, title: string): Promise<void> {
  const order = await packOrder(editing);
  const index = order.findIndex((item) => item.title === title);
  const item = order[index];
  if (item === undefined || index === 0)
    throw new Error(`The pack offers no way to move ${title} up`);
  await show(editing, 'board');
  const row = editing.view.getByTestId(`content-pack-item-${item.id}`);
  movePackRowUp(editing.view, row);
  const expected = order.map((entry) => entry.id);
  expected.splice(index - 1, 2, item.id, order[index - 1]?.id ?? '');
  await settle(
    editing,
    (draft) =>
      JSON.stringify(
        decodePackDefinition(draft.definition)?.items.map((x) => x.puzzleId)
      ) === JSON.stringify(expected)
  );
}

async function moveUpWhile(
  editing: Editing,
  title: string,
  misplaced: () => Promise<boolean>
): Promise<void> {
  for (let move = 0; move < MAX_PACK_MOVES; move++) {
    if (!(await misplaced())) return;
    await moveUp(editing, title);
  }
  throw new Error(`${title} did not settle after ${MAX_PACK_MOVES} moves`);
}

export const editDraftTitleThroughScreen = defineAction({
  pool: false,
  name: 'editDraftTitleThroughScreen',
  act: (s: ContentHarness, clientId: string, title: string) =>
    inDraftEditor(s, clientId, (editing) => typeTitle(editing, title)),
});

export const saveDraftDetailsThroughScreen = defineAction({
  pool: false,
  name: 'saveDraftDetailsThroughScreen',
  act: (s: ContentHarness, clientId: string, valid: boolean) =>
    inDraftEditor(s, clientId, (editing) => typeDetails(editing, valid)),
});

export const movePackPuzzleThroughScreen = defineAction({
  pool: false,
  name: 'movePackPuzzleThroughScreen',
  act: (s: ContentHarness, clientId: string, title: string, before: string) =>
    inDraftEditor(s, clientId, async (editing) => {
      const at = async (name: string) =>
        (await packOrder(editing)).findIndex((item) => item.title === name);
      await moveUpWhile(
        editing,
        title,
        async () => (await at(title)) > (await at(before))
      );
    }),
});

async function pressHistory(editing: Editing, testId: string): Promise<void> {
  const before = await workingDraftOn(
    editing.s,
    editing.clientId,
    editing.documentId
  );
  await show(editing, 'board');
  if (controlOffered(editing.view, testId) !== true)
    throw new Error(`The builder does not offer ${testId}`);
  fireEvent.click(editing.view.getByTestId(testId));
  await settle(editing, (draft) => draft.id !== before?.id);
}

export const undoDraftEditThroughScreen = defineAction({
  pool: false,
  name: 'undoDraftEditThroughScreen',
  act: (s: ContentHarness, clientId: string) =>
    inDraftEditor(s, clientId, (editing) =>
      pressHistory(editing, UNDO_DRAFT_EDIT)
    ),
});

export const redoDraftEditThroughScreen = defineAction({
  pool: false,
  name: 'redoDraftEditThroughScreen',
  act: (s: ContentHarness, clientId: string) =>
    inDraftEditor(s, clientId, (editing) =>
      pressHistory(editing, REDO_DRAFT_EDIT)
    ),
});

export const DRAFT_HISTORY_ACTIONS = [
  editDraftTitleThroughScreen,
  saveDraftDetailsThroughScreen,
  movePackPuzzleThroughScreen,
  undoDraftEditThroughScreen,
  redoDraftEditThroughScreen,
] as const;
