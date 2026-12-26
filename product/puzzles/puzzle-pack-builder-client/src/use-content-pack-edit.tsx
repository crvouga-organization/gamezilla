import { createAsync } from '@platform/async-client/solid';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import {
  type OperationLabels,
  useOperation,
  useOutcome,
} from '@platform/ui-semantic-client/semantic-action';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useCreateId } from '@platform/uuid-client/solid';
import { createPuzzleFromPackMutation } from '@product/game-puzzle-shared/create-pack-puzzle-mutation';
import { editPuzzlePackMutation } from '@product/game-puzzle-shared/edit-pack-mutation';
import type { PackEdit } from '@product/game-puzzle-shared/puzzle-pack-edit';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { createSignal } from 'solid-js';

function useCreateLabels(): OperationLabels {
  const { t } = useLingui();
  return {
    get idle() {
      return t`Create puzzle in this pack`;
    },
    get loading() {
      return t`Creating…`;
    },
    get error() {
      return t`Couldn't create the puzzle`;
    },
  };
}

type PackEditProps = {
  documentId: string;
  writer: ReturnType<typeof useContentDraftSave>;
  onSaved: (id: string) => void;
};

function usePackChange(props: PackEditProps) {
  const { t } = useLingui();
  const mutations = useMutationClient();
  const createId = useCreateId();
  return createAsync({
    operation: async (_context, edit: PackEdit) => {
      await props.writer.save();
      if (props.writer.dirty())
        throw explained(t`Save the current changes before changing the pack.`);
      const draftId = createId();
      const result = await mutations.mutate(editPuzzlePackMutation, {
        documentId: props.documentId,
        parentId: props.writer.draftId(),
        draftId,
        edit,
      });
      if (!result.ok)
        throw explained(
          result.failures[0]?.message ??
            t`The pack change was not saved. Try again.`
        );
      props.onSaved(draftId);
    },
  });
}

function usePackCreate(props: PackEditProps, setCreated: (id: string) => void) {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  return useOperation({
    operation: async () => {
      await props.writer.save();
      const definition = game.client.authoring?.initialDefinition();
      if (props.writer.dirty() || definition === undefined)
        throw explained(
          t`Save the pack and choose a game with a puzzle editor.`
        );
      const puzzleId = createId();
      const packDraftId = createId();
      const result = await mutations.mutate(
        createPuzzleFromPackMutation(game.catalog),
        {
          packId: props.documentId,
          parentId: props.writer.draftId(),
          packDraftId,
          puzzleId,
          puzzleDraftId: createId(),
          body: {
            title: t`Untitled puzzle`,
            description: '',
            difficulty: '',
            definition,
          },
        }
      );
      if (!result.ok)
        throw explained(
          result.failures[0]?.message ??
            t`The new puzzle could not be kept in this pack. Try again.`
        );
      props.onSaved(packDraftId);
      setCreated(puzzleId);
    },
    labels: useCreateLabels(),
  });
}

export function usePuzzlePackEdit(props: PackEditProps) {
  const { t } = useLingui();
  const report = useOutcome();
  const [created, setCreated] = createSignal<string | null>(null);
  const change = usePackChange(props);
  const run = (edit: PackEdit): Promise<void> => change.run(edit);
  const attempt = (edit: PackEdit, onFailure: () => void): void => {
    run(edit).catch(onFailure);
  };
  const failure = (retry?: () => void) => (): void => {
    report({ result: 'failed', message: t`Couldn't change the pack`, retry });
  };
  const execute = (edit: PackEdit): void =>
    attempt(
      edit,
      failure(() => attempt(edit, failure()))
    );
  const create = usePackCreate(props, setCreated);
  return { change, run, execute, create, created };
}
