import type { CompanionMood } from '@platform/turn-game-shared/game-companion';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import type {
  CompanionPrompt,
  CompanionSpeaker,
} from '@product/game-companion-client/guidance';
import type { PuzzleMoveNavProps } from '@product/game-companion-client/review';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import type { HintStage } from '@product/game-puzzle-shared/hint-stage';
import type { PuzzleHistoryPly } from '@product/game-puzzle-shared/move-history';
import type { PuzzlePickState } from '@product/game-puzzle-shared/pick-state';
import type { PuzzleFeedConfig } from '@product/game-puzzle-shared/puzzle-feed-config';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import type { PuzzleStatusKind } from '@product/game-puzzle-shared/status-kind';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import type { PuzzleChallengeMode } from './puzzle-challenge';
import type { PuzzleMoveWriting } from './use-puzzle-notation';

type PuzzlePlayCompanion = {
  readonly prompt?: CompanionPrompt | undefined;
  readonly message: string;
  readonly mood?: CompanionMood | undefined;
  readonly contextKey?: string | undefined;
  readonly handles?:
    | {
        readonly observation: string;
        readonly purpose: string;
        readonly puzzleId: string;
      }
    | undefined;
};

export type PuzzleShownRatingChange = 'unrated' | number | null;

export type PuzzleLineModel = {
  readonly plies: readonly PuzzleHistoryPly[];
  readonly selectedSolveIdx: number;
  readonly interactive: boolean;
  readonly awaiting: boolean;
  readonly writing: PuzzleMoveWriting;
  readonly nav: PuzzleMoveNavProps;
  readonly onSeek: (solveIdx: number) => void;
};

export type PuzzleFeedSettingsStatus = 'locked' | 'loading' | 'ready';

export type PuzzleFeedThemes = {
  readonly choices: readonly string[];
  readonly label: (theme: string) => string;
};

export type PuzzleFeedSettingsModel = {
  readonly status: PuzzleFeedSettingsStatus;
  readonly denial?: DenialView | undefined;
  readonly config: PuzzleFeedConfig;
  readonly target: number;
  readonly profileRating: number;
  readonly matched: number;
  readonly total: number;
  readonly themes: PuzzleFeedThemes | null;
  readonly onChange: (patch: Partial<PuzzleFeedConfig>) => void;
};

export type PuzzleShareModel = {
  readonly onShare: () => void;
};

export type PuzzleResultModel = {
  readonly completion: PuzzleCompletion | null;
  readonly displayRating: number;
  readonly provisional: boolean;
  readonly puzzleRating: number;
  readonly themes: readonly string[];
};

export type PuzzleFeedSetupViewProps = {
  readonly stage: PuzzlePickState;
  readonly feed: PuzzleFeedSettingsModel;
  /** Rated puzzles left today; empty when unlimited. */
  readonly allowanceLabel: string;
  readonly onStart: () => void;
  /** Drop history and theme filters so every synced puzzle is eligible. */
  readonly onIncludeAllPuzzles: () => void;
  readonly daily?: JSX.Element;
  readonly onPuzzleChallenge?:
    | ((mode: PuzzleChallengeMode) => void)
    | undefined;
  readonly notices?: JSX.Element;
  /** Test-only pick probe (hidden). */
  readonly probe?: JSX.Element;
};

export type PuzzleFeedStageScreenViewProps = {
  readonly supportsMoveBrowsing: boolean;
  readonly statusKind: PuzzleStatusKind;
  /** The solver's side as the game names it, once a position is shown. */
  readonly solverSide?: string | null | undefined;
  /**
   * The solver's last move was right and the line goes on: the turn pill
   * takes the success colour ("Correct · White to move").
   */
  readonly correct?: boolean | undefined;
  readonly companion: PuzzlePlayCompanion;
  /** The companion's words are still being chosen. */
  readonly companionResolving?: boolean | undefined;
  /** Reads the companion's line aloud; silent without. */
  readonly speaker?: CompanionSpeaker | undefined;
  /** Elapsed solve time; null hides the clock. */
  readonly elapsedMs: number | null;
  /** Watching someone else solve: the board and the status line only. */
  readonly spectator: boolean;
  /** Rated puzzles left today; empty when unlimited. */
  readonly allowanceLabel: string;
  readonly ratingChange: PuzzleShownRatingChange;
  /** Who suggested which move, while spectators suggest. */
  readonly legend?: JSX.Element;
  readonly board?: ((available: Accessor<boolean>) => JSX.Element) | undefined;
  readonly line: PuzzleLineModel;
  readonly status: SolveStatus;
  readonly hintStage: HintStage;
  /** The idea is said, so the next hint marks the piece. */
  readonly ideaShown?: boolean | undefined;
  /** A hint was taken, so the solve was not all the solver's own. */
  readonly helped?: boolean | undefined;
  /** The board shows an earlier move than the latest. */
  readonly canGoForward: boolean;
  readonly onHint: () => void;
  readonly onSolution: () => void;
  readonly onRetry: () => void;
  readonly onSkip: () => void;
  readonly onNext: () => void;
  readonly themeLabel?: ((theme: string) => string) | undefined;
  readonly result: PuzzleResultModel;
  /** Null while there is no puzzle to share. */
  readonly share: PuzzleShareModel | null;
  /** Test-only pick probe (hidden). */
  readonly probe?: JSX.Element;
  /** Live regions and probes beside whichever screen shows. */
  readonly overlay?: JSX.Element;
};
