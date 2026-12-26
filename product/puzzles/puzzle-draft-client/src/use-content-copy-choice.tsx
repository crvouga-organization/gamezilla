import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useCreateId } from '@platform/uuid-client/solid';
import { choosePuzzleContentDraftMutation } from '@product/game-puzzle-shared/choose-content-draft-mutation';
import type {
  ContentDocument,
  ContentDraft,
} from '@product/game-puzzle-shared/content-types';
import { useContentText } from '@product/moderation-client/use-content-text';
import { createSignal } from 'solid-js';
import { usePuzzlePacksLibraryState } from './puzzle-packs-library-context';

type Choice = { source: ContentDraft; expected: string; draftId: string };
export function useContentCopyChoice(props: {
  document: ContentDocument;
  onChoose: (draft: ContentDraft) => void;
}) {
  const { t } = useLingui();
  const data = usePuzzlePacksLibraryState();
  const text = useContentText();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const [choice, setChoice] = createSignal<Choice | null>(null);
  const select = (id: string): void => {
    const expected = props.document.working_draft_id;
    const source = data
      .content()
      .drafts.find(
        (draft) => draft.id === id && draft.document_id === props.document.id
      );
    if (source !== undefined && expected !== null)
      setChoice({
        source,
        expected,
        draftId: createId(),
      });
  };
  const choose = async (): Promise<void> => {
    const selected = choice();
    if (selected === null) return;
    const result = await mutations.mutate(choosePuzzleContentDraftMutation, {
      documentId: props.document.id,
      chosenDraftId: selected.source.id,
      expectedDraftId: selected.expected,
      draftId: selected.draftId,
    });
    if (!result.ok)
      throw explained(
        result.failures[0]?.message ??
          t`The working draft changed. Open the kept copies and choose again.`
      );
    props.onChoose({
      ...selected.source,
      id: selected.draftId,
      parent_id: selected.source.id,
      conflicted: false,
    });
  };
  return {
    visible: () => choice() !== null,
    title: () => text.title(choice()?.source),
    close: () => setChoice(null),
    select,
    choose,
  };
}
