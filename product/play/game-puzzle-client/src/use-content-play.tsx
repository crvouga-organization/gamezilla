import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId } from '@platform/uuid-client/solid';
import { chooseAttemptOpening } from '@product/game-puzzle-shared/attempt-library';
import { startPuzzleAttemptMutation } from '@product/game-puzzle-shared/start-attempt-mutation';
import { useDecision } from '@product/permissions-client/use-can';
import {
  type Refusal,
  useRefusalWords,
} from '@product/permissions-client/use-refusal-words';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { type Accessor, createSignal } from 'solid-js';

import { puzzleStartNotice } from './content-sync-error';

type StartRefusal = Refusal & { readonly code: string };

export function usePuzzleStartWords() {
  const { i18n, t } = useLingui();
  const sync = useSyncEngine();
  const refusalWords = useRefusalWords();
  return (refusal: StartRefusal | undefined): string => {
    const notice = puzzleStartNotice(refusal, sync.getStatus());
    if (notice !== null) return i18n()._(notice);
    return (
      refusalWords(refusal) ??
      t`The attempt could not be saved. Try starting again.`
    );
  };
}

type ContentPlayFailure = {
  readonly revisionId: string;
  readonly packRevisionId: string | null;
  readonly startedFrom: number | undefined;
  readonly message: string;
};

type PlayTarget = Omit<ContentPlayFailure, 'message'>;

export type ContentPlay = {
  readonly play: (
    revisionId: string,
    packRevisionId: string | null,
    startedFrom?: number
  ) => void;
  readonly starting: Accessor<string | null>;
  readonly failure: Accessor<ContentPlayFailure | null>;
  readonly retry: () => void;
  readonly allowed: Accessor<boolean>;
};

type StartPorts = {
  readonly game: ReturnType<typeof useContentGame>;
  readonly mutations: ReturnType<typeof useMutationClient>;
  readonly createId: ReturnType<typeof useCreateId>;
  readonly words: ReturnType<typeof usePuzzleStartWords>;
  readonly setStarting: (revisionId: string | null) => void;
  readonly setFailure: (failure: ContentPlayFailure | null) => void;
};

async function startAttempt(
  ports: StartPorts,
  target: PlayTarget
): Promise<void> {
  const { revisionId, packRevisionId } = target;
  const attemptId = ports.createId();
  ports.setStarting(revisionId);
  ports.setFailure(null);
  try {
    const result = await ports.mutations.mutate(
      startPuzzleAttemptMutation(ports.game.catalog),
      { revisionId, packRevisionId, attemptId, positionId: ports.createId() }
    );
    if (result.ok) {
      ports.game.open({ kind: 'attempt', attemptId });
      return;
    }
    ports.setFailure({
      ...target,
      message: ports.words(result.failures[0]),
    });
  } catch (error) {
    ports.setFailure({
      ...target,
      message: error instanceof Error ? error.message : String(error),
    });
  } finally {
    ports.setStarting(null);
  }
}

export function useContentPlay(): ContentPlay {
  const words = usePuzzleStartWords();
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const decision = useDecision(PERMISSION.puzzlesPlay);
  const [starting, setStarting] = createSignal<string | null>(null);
  const [failure, setFailure] = createSignal<ContentPlayFailure | null>(null);
  const start = (target: PlayTarget) =>
    startAttempt(
      {
        game,
        mutations,
        createId,
        words,
        setStarting,
        setFailure,
      },
      target
    );
  const play: ContentPlay['play'] = (
    revisionId,
    packRevisionId,
    startedFrom
  ) => {
    if (starting() !== null || !decision().allowed) return;
    const opening = chooseAttemptOpening({
      content: data.content(),
      play: data.play(),
      game: game.content,
      revisionId,
      packRevisionId,
      startedFrom,
    });
    if (opening.kind === 'resume') {
      game.open({ kind: 'attempt', attemptId: opening.attemptId });
      return;
    }
    void start({ revisionId, packRevisionId, startedFrom });
  };
  return {
    play,
    starting,
    failure,
    retry: () => {
      const failed = failure();
      if (failed !== null)
        play(failed.revisionId, failed.packRevisionId, failed.startedFrom);
    },
    allowed: () => decision().allowed,
  };
}
