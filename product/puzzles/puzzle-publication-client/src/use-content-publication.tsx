import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import type { ContentProof } from '@product/game-puzzle-shared/content-proof';
import type { ContentDocument } from '@product/game-puzzle-shared/content-types';
import { publishPuzzleContentMutation } from '@product/game-puzzle-shared/publish-content-mutation';
import { validatePuzzleContentDraftMutation } from '@product/game-puzzle-shared/validate-content-mutation';
import {
  type ContentGame,
  useContentGame,
} from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';

export type ContentPublicationProps = {
  document: ContentDocument;
  writer: ReturnType<typeof useContentDraftSave>;
};

type PublicationPorts = {
  readonly props: ContentPublicationProps;
  readonly game: ContentGame;
  readonly proof: () => ContentProof | null;
  readonly mutations: ReturnType<typeof useMutationClient>;
  readonly keepChanges: () => string;
  readonly notChecked: () => string;
};

async function runPublication(
  ports: PublicationPorts,
  publish: boolean
): Promise<void> {
  const { props, game, mutations } = ports;
  await props.writer.save();
  if (props.writer.dirty()) throw new Error(ports.keepChanges());
  const proof = ports.proof();
  const args = {
    documentId: props.document.id,
    draftId: props.writer.draftId(),
    ...(proof?.kind === 'playtest'
      ? { playtestAttemptId: proof.attemptId }
      : {}),
  };
  const result = await mutations.mutate(
    publish
      ? publishPuzzleContentMutation(game.catalog)
      : validatePuzzleContentDraftMutation(game.catalog),
    args
  );
  if (!result.ok)
    throw explained(result.failures[0]?.message ?? ports.notChecked());
}

export function useContentPublication(
  props: ContentPublicationProps,
  proof: () => ContentProof | null
) {
  const { t } = useLingui();
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const mutations = useMutationClient();
  const ports: PublicationPorts = {
    props,
    game,
    proof,
    mutations,
    keepChanges: () =>
      t`Keep the current changes before publishing. Try saving again.`,
    notChecked: () => t`The draft could not be checked. Try again.`,
  };
  const draft = () =>
    data.content().drafts.find((entry) => entry.id === props.writer.draftId());
  return {
    draft,
    validate: () => runPublication(ports, false),
    publish: () => runPublication(ports, true),
    proven: () => ports.proof() !== null,
  };
}
