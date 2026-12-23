import type { ContentProof } from '@product/game-puzzle-shared/content-proof';
import type { ContentDocument } from '@product/game-puzzle-shared/content-types';
import { withdrawPuzzleContentMutation } from '@product/game-puzzle-shared/withdraw-content-mutation';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import type { useContentDraftSave } from '@product/puzzle-draft-client/use-content-draft-save';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { type Accessor, createMemo } from 'solid-js';
import { contentBuilderStanding } from './content-builder-standing';
import { useContentPublicationStatus } from './content-publication-status';
import type { PackGap } from './content-publication-steps';
import { useContentPublication } from './use-content-publication';
import { useContentPublicationCopyState } from './use-content-publication-copy-state';

function useWithdraw(documentId: () => string): () => Promise<void> {
  const { t } = useLingui();
  const mutations = useMutationClient();
  return async () => {
    const result = await mutations.mutate(withdrawPuzzleContentMutation, {
      documentId: documentId(),
    });
    if (!result.ok)
      throw explained(
        result.failures[0]?.message ??
          t`The publication could not be withdrawn. Try again.`
      );
  };
}

export function useContentAuthorPublication(
  document: Accessor<ContentDocument>,
  writer: ReturnType<typeof useContentDraftSave>,
  checks: {
    playable?: () => boolean;
    proof?: () => ContentProof | null;
    waiting?: () => readonly { id: string; title: string }[];
    packGap?: () => PackGap | null;
  }
) {
  const game = useContentGame();
  const source = {
    get document() {
      return document();
    },
    writer,
  };
  const tools = useContentPublication(source, checks.proof ?? (() => null));
  const copyState = useContentPublicationCopyState(source);
  const status = useContentPublicationStatus(() => document().id);
  const withdraw = useWithdraw(() => document().id);
  const playable = checks.playable ?? (() => true);
  const packGap = checks.packGap ?? (() => null);
  const waitingOn = () => checks.waiting?.().map((item) => item.title) ?? [];
  const standing = createMemo(() =>
    contentBuilderStanding({
      kind: document().kind,
      validation: tools.draft()?.validation_status ?? null,
      proven: tools.proven(),
      waitingOn: waitingOn(),
      copyState: copyState(),
      playable: playable(),
      packGap: packGap(),
    })
  );
  return {
    tools,
    copyState,
    status,
    withdraw,
    playable,
    standing,
    waitingOn,
    packGap,
    openWaiting: (): void => {
      const documentId = checks.waiting?.()[0]?.id;
      if (documentId !== undefined) game.open({ kind: 'builder', documentId });
    },
    viewPublication: (): void => {
      const revisionId = document().published_revision_id;
      if (revisionId !== null)
        game.open({ kind: 'edition', revisionId, packRevisionId: null });
    },
  };
}

export type ContentAuthorPublication = ReturnType<
  typeof useContentAuthorPublication
>;
