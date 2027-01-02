import type { CompanionMood, GameCompanion } from './game-companion';
import type { GameCues } from './game-cue';
import type { GameFrame } from './game-frame';
import type { BotDifficulty, GameSide, RecordedMove } from './game-rules';
export type GameSimulationControls = {
  readonly paused: boolean;
  readonly stale: boolean;
  readonly sides: readonly GameSide[];
  readonly elsewhere?: readonly GameSide[];
  readonly claim?: () => void;
  readonly onInput: (side: GameSide, input: unknown) => void;
  readonly onRelease: () => void;
};
export type GameArrival = {
  readonly before: string;
  readonly after: string;
};
export type GameBoardSeat = {
  readonly side: GameSide;
  readonly name?: string | undefined;
  readonly bot?: BotDifficulty | undefined;
};
export type GameBoardProps = {
  /**
   * Who sits at each side, so a board names a player rather than their
   * colour; absent or nameless where the names are not known.
   */
  readonly seats?: readonly GameBoardSeat[] | undefined;
  /**
   * The board shows a recorded game, not a live table: nothing on it can be
   * played and nothing on it is waiting on another player.
   */
  readonly replay?: boolean | undefined;
  /**
   * The position in which the game at this table ended, however it ended: on
   * the board, by a resignation, an agreed draw or a lost clock. Absent while
   * the game goes on. A position tells only the first of these, so a board
   * puts away its tools, its plans and its words about the next move by this,
   * also while the viewer steps back through the moves.
   */
  readonly finalPosition?: string | undefined;
  readonly privateChoices?:
    | readonly {
        readonly side: GameSide;
        readonly hand: string;
        readonly commitment: string;
        readonly ply: number;
      }[]
    | undefined;
  readonly replayMoves?: readonly RecordedMove[] | undefined;
  readonly onBrowse?:
    | ((direction: 'back' | 'forward' | 'start' | 'end') => void)
    | undefined;
  readonly simulation?: GameSimulationControls | undefined;
  readonly position: string;
  /** Public moves through the displayed position. */
  readonly playedMoves?: readonly RecordedMove[] | undefined;
  readonly completedReplay?: boolean | undefined;
  /**
   * The action that reached `position`, as the game writes it, so a board
   * can mark the last move even when it opens part-way through a game;
   * `null` or absent before the first move or where it is not known.
   */
  readonly lastAction?: string | null | undefined;
  readonly orientation: GameSide;
  /** Seat eligible to plan a reply. Only interactive grants permission to submit. */
  readonly livePlayer?: GameSide | null | undefined;
  readonly interactive: boolean;
  readonly sound?: boolean | undefined;
  readonly syncKey: number;
  readonly onAction: (action: string) => void;
  readonly testId: string;
  /**
   * The viewer's own private setup, for a game whose sides prepare one;
   * `null` for anyone else (a watcher) and for every other game. A board
   * never receives another side's setup.
   */
  readonly setup: string | null;
  /**
   * The viewer's own hand, for a game whose authority deals hands; `null`
   * for a watcher and for every other game. A board never receives another
   * side's hand.
   */
  readonly hand: string | null;
  /**
   * In a game with private commitments: the sides that have committed in the
   * phase open now (everyone sees which, never what), and the viewer's own
   * commitment, `null` until they make one. Empty and `null` otherwise.
   */
  readonly committed: readonly GameSide[];
  readonly commitment: string | null;
  /**
   * A draw offered to the viewer waits for their answer. Their move still
   * declines it, so the board stays playable, but a board that prompts the
   * next move says the answer comes first rather than only to move.
   */
  readonly drawToAnswer?: boolean | undefined;
  readonly arrival?: GameArrival | null | undefined;
  /**
   * An action the companion points at on the board, as the game writes it;
   * `null` or absent when it points at none.
   */
  readonly suggested?: string | null | undefined;
  /**
   * The square or target the opponent is currently hovering or considering
   * on their turn; `null` or absent when none is known.
   */
  readonly opponentAim?: string | null | undefined;
  /**
   * Reports the square or target the local player is hovering or considering
   * on their turn so the room can share live targeting presence.
   */
  readonly onAimPreview?: ((target: string | null) => void) | undefined;
};
export type GameSetupBoardProps = {
  /** The arrangement so far, as the game writes it; `''` before anything is placed. */
  readonly setup: string;
  /** The configuring position carrying agreed game options, when known. */
  readonly position?: string | undefined;
  readonly side: GameSide;
  /** A ready or chosen setup cannot change. */
  readonly locked: boolean;
  readonly onChange: (setup: string) => void;
  readonly testId: string;
};
export type PracticeLine = {
  readonly onSolved?: () => void;
  readonly position: string;
  readonly actions: readonly string[];
  readonly title: string;
  readonly explanation: string;
};

export type GameStudyProps = {
  readonly position?: string | undefined;
  readonly exercises?: readonly PracticeLine[] | undefined;
  readonly onExit: () => void;
};

export type GameCompanionTip = {
  readonly topic: string;
  readonly message: string;
  readonly mood: CompanionMood;
  readonly urgent?: boolean;
  readonly quiet?: boolean;
  readonly opening?: boolean;
  readonly cells?: readonly string[];
};

export type PortableGame = {
  readonly position: string;
  readonly moves: readonly RecordedMove[];
  readonly result: 'won' | 'draw' | 'aborted';
  readonly winners: readonly GameSide[];
  readonly endedAt: string | null;
};

export type GamePresentation<View = unknown> = {
  readonly directBoard?: boolean | undefined;
  readonly Study?: (props: GameStudyProps) => View;
  readonly name: () => string;
  readonly goal?: () => string;
  readonly ruleReminder?: (position: string) => string;
  readonly companionTip?: (
    position: string,
    viewer: GameSide,
    hand?: string | null
  ) => GameCompanionTip | null;
  readonly companion?: () => Promise<GameCompanion>;
  readonly canFlip: boolean;
  readonly id: string;
  readonly Board: (props: GameBoardProps) => View;
  readonly AnalysisBoard?: (props: GameBoardProps) => View;
  readonly SetupBoard?: (props: GameSetupBoardProps) => View;
  readonly sideLabel: (side: GameSide) => string;
  readonly frame: GameFrame<View>;
  readonly endingDescription: (reason: string) => string | undefined;
  readonly teamResultLabel?: (position: string) => string | undefined;
  readonly rulesDrawDescription?: (position: string) => string | undefined;
  readonly timeoutDrawDescription?: (flagged: GameSide) => string;
  readonly endingLabel: (reason: string) => string;
  readonly refusalDescription?: (reason: string) => string | undefined;
  readonly historyPgn?: {
    write: (game: PortableGame) => string;
    read: (text: string) => PortableGame | null;
  };
  readonly publicHistoryPosition?: (position: string) => string;
  readonly historyNumberedMoves?: boolean;
  readonly historyPositionKey?: (position: string) => string | undefined;
  readonly historyVariant?: (position: string) => string | undefined;
  readonly moveHeading?: () => string;
  readonly cues: GameCues;
};
