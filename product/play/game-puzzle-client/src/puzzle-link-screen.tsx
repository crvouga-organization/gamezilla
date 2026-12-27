import type { TurnGames } from '@platform/turn-game-shared/game-rules';
import {
  useLocalSearchParams,
  useRouter,
} from '@platform/ui-semantic-client/semantic-navigation';
import { puzzleIdOfRouteParam } from '@product/game-puzzle-shared/puzzle-link';
import { puzzleNamespaceOf } from '@product/game-puzzle-shared/puzzle-namespace';
import { useDeniedView } from '@product/puzzle-draft-client/use-denied-view';
import type { JSX } from '@solidjs/web';
import { createMemo, Show, untrack } from 'solid-js';
import {
  PuzzleLinkScreenView,
  type PuzzleLinkStatus,
} from './puzzle-link-screen-view';
import type { PuzzleLinkOpening } from './use-puzzle-link-opening';
import { usePuzzleLinkOpening } from './use-puzzle-link-opening';

function gameOfPuzzle(turnGames: TurnGames, puzzleId: string): string | null {
  const namespace = puzzleNamespaceOf(puzzleId);
  return (
    turnGames.games.find(
      (game) => game.capabilities.puzzles?.namespace === namespace
    )?.rules.id ?? null
  );
}

const UNAVAILABLE: PuzzleLinkOpening = { kind: 'unavailable' };

const noop = (): void => {};

export function PuzzleLinkScreen(props: {
  readonly turnGames: TurnGames;
}): JSX.Element {
  const params = useLocalSearchParams<{ puzzleId?: string | undefined }>();
  const puzzleId = () => puzzleIdOfRouteParam(params().puzzleId ?? '');
  const gameId = createMemo(() => gameOfPuzzle(props.turnGames, puzzleId()));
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
  const denial = useDeniedView({
    get decision() {
      const current = opening();
      return current.kind === 'spaceLimited' ? current.decision : null;
    },
  });
  return (
    <PuzzleLinkScreenView
      status={linkStatus(opening())}
      denial={denial()}
      onRetry={props.retry}
      onGoHome={() => router.replace('/')}
    />
  );
}
