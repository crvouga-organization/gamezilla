import { chooseAttemptOpening } from '@libs/game-puzzle-shared-ts/attempt-library';
import { startPuzzleAttemptMutation } from '@libs/game-puzzle-shared-ts/start-attempt-mutation';
import { useDecision } from '@libs/permissions-client-ts/use-can';
import {
  type Refusal,
  useRefusalWords,
} from '@libs/permissions-client-ts/use-refusal-words';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { useMutationClient } from '@pkgs/sync-engine-client-ts/mutation-client-context';
import { useCreateId } from '@pkgs/uuid-client-ts/solid';
import { type Accessor, createSignal } from 'solid-js';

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
  readonly words: (refusal: Refusal | undefined) => string;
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
  const { t } = useLingui();
  const game = useContentGame();
  const data = useContentLibraryState();
  const mutations = useMutationClient();
  const createId = useCreateId();
  const refusalWords = useRefusalWords();
  const decision = useDecision(PERMISSION.puzzlesPlay);
  const [starting, setStarting] = createSignal<string | null>(null);
  const [failure, setFailure] = createSignal<ContentPlayFailure | null>(null);
  const start = (target: PlayTarget) =>
    startAttempt(
      {
        game,
        mutations,
        createId,
        words: (refusal) =>
          refusalWords(refusal) ??
          t`The attempt could not be saved. Try starting again.`,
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
