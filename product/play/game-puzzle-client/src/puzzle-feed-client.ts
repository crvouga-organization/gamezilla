import type { CompanionMood } from '@platform/turn-game-shared/game-companion';
import type {
  GameBoardProps,
  GameStudyProps,
} from '@platform/turn-game-shared/game-presentation';
import type { PuzzleMarks } from '@platform/turn-game-shared/game-puzzle-feed';
import type { GameSide } from '@platform/turn-game-shared/game-rules';
import type { PuzzleCompletion } from '@product/game-puzzle-shared/completion';
import type { HintStage } from '@product/game-puzzle-shared/hint-stage';
import type { SolveStatus } from '@product/game-puzzle-shared/solve-status';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import type { CatalogueLoadCopy } from './catalogue-load-client';

export type PuzzleBoardMarks = {
  readonly wrong: string | null;
  readonly hint: string | null;
  readonly solution: PuzzleMarks | null;
};

export type PuzzleSuggestion = {
  readonly by: string;
  readonly from: string;
  readonly to: string;
  readonly contributors: readonly string[];
};

export type PuzzleBoardProps = GameBoardProps & {
  /** Solving (moves, marks, suggestions) or reviewing a line (read-only). */
  readonly mode: 'play' | 'review';
  readonly progression: 'turn' | 'step' | 'jump';
  readonly replyWindowMs?: number | undefined;
  readonly marks: PuzzleBoardMarks;
  readonly suggestions: readonly PuzzleSuggestion[];
  /**
   * The line's action that led to the position shown (the setup move, the
   * opponent's reply), for the board to mark where it came from and went;
   * absent or null when there is none to mark.
   */
  readonly lastAction?: string | null | undefined;
};

export type PuzzleAttempt = {
  readonly puzzleId: Accessor<string>;
  readonly status: Accessor<SolveStatus>;
  readonly line: Accessor<string>;
  readonly solveIdx: Accessor<number>;
  readonly layoutKey: Accessor<number>;
  readonly position: Accessor<string | null>;
  readonly solverSide: Accessor<GameSide>;
  readonly hintStage: Accessor<HintStage>;
  readonly hintFrom: Accessor<string | null>;
  readonly hintTo: Accessor<string | null>;
  readonly nextAction: Accessor<string | null>;
  readonly remaining: Accessor<readonly string[]>;
  readonly wrongAction: Accessor<string | null>;
  readonly interactive: Accessor<boolean>;
  readonly opponentReplying: Accessor<boolean>;
  readonly viewingHistory: Accessor<boolean>;
  readonly spectating: Accessor<boolean>;
  readonly leadsPuzzle: Accessor<boolean>;
  readonly statusKind: Accessor<string>;
  readonly clockElapsedMs: Accessor<number | null>;
  readonly rating: Accessor<number>;
  readonly themes: Accessor<readonly string[]>;
  readonly helped: Accessor<boolean>;
  readonly suggestionsProbe: Accessor<string>;
  readonly completion: Accessor<PuzzleCompletion | null>;
};

export type PuzzleCompanionLine = {
  readonly kind: string;
  readonly mood: CompanionMood;
  readonly purpose: string;
  readonly puzzleId: string;
  readonly positionKey: string;
  readonly text: string;
};

export type PuzzleFeedback = {
  readonly onCorrectMove: () => void;
  readonly onWrongMove: () => void;
  readonly onSolved: () => void;
  readonly onRatingComplete: (delta: number) => void;
};

export type PuzzleFeedClient = {
  readonly supportsMoveBrowsing?: boolean | undefined;
  readonly Study?: (props: GameStudyProps) => JSX.Element;
  readonly Board: (props: PuzzleBoardProps) => JSX.Element;
  readonly companion?: (attempt: PuzzleAttempt) => PuzzleCompanionLine | null;
  readonly idea?: (solution: {
    readonly position: string;
    readonly action: string;
  }) => string | null;
  readonly Companion?: (props: {
    readonly attempt: PuzzleAttempt;
  }) => JSX.Element;
  readonly themes?: {
    readonly practice?: readonly string[];
    readonly choices: readonly string[];
    readonly label: (theme: string) => string;
  };
  readonly notation?: {
    readonly choices: readonly string[];
    readonly format: (label: string, notation: string) => string;
    readonly moveNumber?: (before: string, plyIndex: number) => string | null;
  };
  readonly catalogue?: CatalogueLoadCopy;
};
