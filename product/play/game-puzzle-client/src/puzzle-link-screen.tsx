import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { puzzleIdOfRouteParam } from '@product/game-puzzle-shared/puzzle-link';
import { puzzleNamespaceOf } from '@product/game-puzzle-shared/puzzle-namespace';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { useOpeningTimeout } from './daily-puzzle-loading';
import type { PuzzleLinkGame } from './puzzle-link-games';
import {
  PuzzleLinkScreenView,
  type PuzzleLinkStatus,
} from './puzzle-link-screen-view';
import { usePrepareGames } from './use-prepare-games';
import type { PuzzleLinkOpening } from './use-puzzle-link-opening';
import { usePuzzleLinkOpening } from './use-puzzle-link-opening';

function gameOfPuzzle(
  games: readonly PuzzleLinkGame[],
  puzzleId: string
): string | null {
  const namespace = puzzleNamespaceOf(puzzleId);
  return games.find((game) => game.namespace === namespace)?.id ?? null;
}

const UNAVAILABLE: PuzzleLinkOpening = { kind: 'unavailable' };

const noop = (): void => {};

export function PuzzleLinkScreen(props: {
  readonly games: readonly PuzzleLinkGame[];
}): JSX.Element {
  usePrepareGames();
  const params = useLocalSearchParams<{ puzzleId?: string | undefined }>();
  const puzzleId = () => puzzleIdOfRouteParam(params().puzzleId ?? '');
  const gameId = createMemo(() => gameOfPuzzle(props.games, puzzleId()));
  return (
    <Show
      when={gameId()}
      keyed
      fallback={<PuzzleLinkOutcome opening={() => UNAVAILABLE} retry={noop} />}
    >
      {(id) => <PuzzleLinkOpener puzzleId={puzzleId} gameId={id} />}
    </Show>
  );
}

export function PuzzleLinkOpener(props: {
  readonly puzzleId: () => string;
  readonly dailyNumber?: number;
  readonly gameId: string;
}): JSX.Element {
  const opening = usePuzzleLinkOpening(
    props.puzzleId,
    untrack(() => props.gameId),
    untrack(() => props.dailyNumber)
  );
  return <PuzzleLinkOutcome opening={opening.opening} retry={opening.retry} />;
}

function linkStatus(opening: PuzzleLinkOpening): PuzzleLinkStatus {
  return opening.kind === 'spaceLimited' ? 'denied' : opening.kind;
}

export function PuzzleLinkOutcome(props: {
  readonly opening: () => PuzzleLinkOpening;
  readonly retry: () => void;
}): JSX.Element {
  const router = useRouter();
  const opening = () => props.opening();
  const [attempt, setAttempt] = createSignal(0);
  const expired = useOpeningTimeout(() =>
    opening().kind === 'opening' ? attempt() : null
  );
  const denial = useDeniedView({
    get decision() {
      const current = opening();
      return current.kind === 'spaceLimited' ? current.decision : null;
    },
  });
  return (
    <PuzzleLinkScreenView
      status={
        opening().kind === 'opening' && expired()
          ? 'failed'
          : linkStatus(opening())
      }
      denial={denial()}
      onRetry={() => {
        setAttempt((count) => count + 1);
        props.retry();
      }}
      onGoHome={() => router.replace('/')}
    />
  );
}
