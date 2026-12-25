import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { useCreateId } from '@platform/uuid-client/solid';
import type { ContentKind } from '@product/game-puzzle-shared/content-types';
import { createPuzzleContentMutation } from '@product/game-puzzle-shared/create-content-mutation';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { type Accessor, createSignal } from 'solid-js';

export type ContentCreateState =
  | { readonly status: 'idle' }
  | { readonly status: 'creating'; readonly kind: ContentKind }
  | {
      readonly status: 'created';
      readonly kind: ContentKind;
      readonly documentId: string;
    }
  | {
      readonly status: 'failed';
      readonly kind: ContentKind;
      readonly message: string;
    };

function useCreateDraft(): (kind: ContentKind) => Promise<string> {
  const { t } = useLingui();
  const game = useContentGame();
  const mutations = useMutationClient();
  const createId = useCreateId();
  return async (kind) => {
    const documentId = createId();
    const definition =
      kind === 'pack'
        ? '{"items":[]}'
        : game.client.authoring?.initialDefinition();
    if (definition === undefined)
      throw explained(t`Choose a game with a puzzle editor.`);
    const result = await mutations.mutate(
      createPuzzleContentMutation(game.catalog),
      {
        documentId,
        draftId: createId(),
        gameId: game.id,
        kind,
        body: {
          title: kind === 'pack' ? t`Untitled pack` : t`Untitled puzzle`,
          description: '',
          difficulty: '',
          definition,
        },
      }
    );
    if (!result.ok)
      throw explained(
        result.failures[0]?.message ??
          t`The draft could not be created. Try again.`
      );
    return documentId;
  };
}

export function useContentCreate(): {
  readonly state: Accessor<ContentCreateState>;
  readonly create: (kind: ContentKind) => void;
} {
  const { t } = useLingui();
  const game = useContentGame();
  const createDraft = useCreateDraft();
  const [state, setState] = createSignal<ContentCreateState>({
    status: 'idle',
  });
  const create = (kind: ContentKind): void => {
    if (state().status === 'creating') return;
    setState({ status: 'creating', kind });
    createDraft(kind).then(
      (documentId) => {
        setState({ status: 'created', kind, documentId });
        game.open({ kind: 'builder', documentId });
      },
      (failure: unknown) =>
        setState({
          status: 'failed',
          kind,
          message:
            failure instanceof Error
              ? failure.message
              : t`The draft could not be created. Try again.`,
        })
    );
  };
  return { state, create };
}
