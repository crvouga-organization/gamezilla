import { t } from '@lingui/core/macro';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useNavigationState } from '@platform/ui-semantic-client/semantic-navigation';
import { useMyId } from '@product/auth-client/use-current-user';
import { SelectReviewPuzzle } from '@product/game-puzzle-shared/puzzle-review-selection';
import type { PuzzleGameLogEntry } from '@product/game-puzzle-shared/stats';
import {
  DefineBackButton,
  DefineSpaceTitle,
  useGameChoicesName,
} from '@product/spaces-client/spaces-nav-context';
import { useGameScreen } from '@product/spaces-client/use-game-screen';
import { useSpaceRoomDispatch } from '@product/spaces-client/use-space-room-selector';
import { useScreenPlace } from '@product/turn-game-client/use-screen-place';
import type { JSX } from '@solidjs/web';
import { createMemo, untrack } from 'solid-js';
import { usePuzzleGame } from './puzzle-feed-game-context';
import { usePracticeQueue } from './puzzle-practice-schedule';
import { PUZZLE_SCREEN } from './puzzle-screens';
import {
  PUZZLE_STATS_PLACES,
  type PuzzleStatsPlace,
  type PuzzleStatsStage,
  puzzleStatsStageOf,
} from './puzzle-stats-places';
import {
  type PuzzleStatsReturn,
  PuzzleStatsReturnContext,
} from './puzzle-stats-return';
import { PuzzleStatsScreenView } from './puzzle-stats-screen-view';
import { usePracticeProgress } from './use-practice-progress';
import { usePuzzleHistory } from './use-puzzle-history';
import { useCanLeadSpacePuzzle } from './use-puzzle-space-role';

function useOpenPuzzleReview(
  returning: PuzzleStatsReturn | undefined,
  place: () => PuzzleStatsPlace
): (entry: PuzzleGameLogEntry) => void {
  const dispatch = useSpaceRoomDispatch();
  const gameScreen = useGameScreen();
  const leads = useCanLeadSpacePuzzle();
  return (entry) => {
    if (!leads()) {
      gameScreen.show(PUZZLE_SCREEN.review);
      return;
    }
    if (returning !== undefined) returning.place = place();
    dispatch(
      SelectReviewPuzzle({
        puzzleId: entry.puzzleId,
        solveIdx: 0,
      })
    );
    gameScreen.show(PUZZLE_SCREEN.review);
  };
}

/**
 * A game's puzzle stats in a space: the stats' place machine over the
 * player's synced history. A row of the log opens that puzzle's review,
 * the space's own screen. Back restores the list that opened it.
 */
export function PuzzleStatsScreen(props: {
  /** Back from the summary, when it is not to the game's choices. */
  readonly onBack?: (() => void) | undefined;
  readonly backLabel?: string | undefined;
}): JSX.Element {
  const gameScreen = useGameScreen();
  const choices = useGameChoicesName();
  const history = usePuzzleHistory();
  const { client, gameId } = usePuzzleGame();
  const progress = usePracticeProgress(useMyId(), gameId);
  const queue = usePracticeQueue(history.gameLog, progress.retries);
  const returning = PuzzleStatsReturnContext.useOptional();
  const stage = createMemo<PuzzleStatsStage>(() =>
    puzzleStatsStageOf({ loading: history.loading() })
  );
  const nav = useScreenPlace(
    PUZZLE_STATS_PLACES,
    stage,
    useNavigationState('puzzle-stats-place')
  );
  createSteadyEffect(stage, (current) => {
    if (current !== 'ready' || !returning?.place) return;
    const place = returning.place;
    returning.place = null;
    untrack(() => nav.open(place));
  });
  const atHome = (): boolean => nav.place().screen === 'summary';

  const back = (): void => {
    if (nav.back()) return;
    if (props.onBack === undefined) gameScreen.showChoices();
    else props.onBack();
  };

  const openReview = useOpenPuzzleReview(returning, nav.place);

  return (
    <>
      <DefineBackButton
        onPress={back}
        label={atHome() ? (props.backLabel ?? choices()) : t`Puzzle stats`}
      />
      <DefineSpaceTitle title={t`Puzzle stats`} />
      <PuzzleStatsScreenView
        stage={stage()}
        place={nav.place()}
        onOpen={nav.open}
        stats={history.stats()}
        saved={progress.saved()}
        queue={client.Study ? queue() : undefined}
        practiced={client.Study ? progress.practiced() : undefined}
        gameLog={history.gameLog()}
        onSelectEntry={openReview}
      />
    </>
  );
}
