import type { PlayfieldKind } from '@platform/turn-game-shared/game-frame';
import type { GameCompanionTip } from '@platform/turn-game-shared/game-presentation';
import type {
  BotDifficulty,
  GameSide,
} from '@platform/turn-game-shared/game-rules';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import type { CompanionFacts } from '@product/game-companion-shared/companion-session';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import type { PlayMode } from '@product/game-session-shared/game-session-state';
import type { SessionPosition } from '@product/game-ui-client/game-activity';
import type { JSX } from '@solidjs/web';
import type { CompanionReview } from './companion-review-view';
import type { FrameReviewHandlers } from './game-frame-moves-view';
import type { FrameConfirm, FrameConfirmOperation } from './game-frame-shell';
import type {
  FrameCompanion,
  FrameConnection,
  FrameInvitee,
  FrameNext,
  FramePeople,
  FramePhase,
  FramePlay,
  FramePlaySetup,
  FrameRecord,
  FrameResult,
  FrameSetup,
  FrameStatus,
  FrameTable,
  FrameWaitingPerson,
} from './game-frame-view-types';
import type { FriendSettings } from './use-game-session-choices';

export type GameSessionScreenViewProps = FrameReviewHandlers & {
  /** The moves view opened or closed, so the board can take step gestures. */
  readonly onReviewing?: ((reviewing: boolean) => void) | undefined;
  readonly title: JSX.Element;
  readonly boardTip?: GameCompanionTip | null | undefined;
  /** What the companion knows about this game, to tailor what it says. */
  readonly companionFacts?: CompanionFacts | null | undefined;
  readonly gameKey?: string | undefined;
  /** How the game is won, in one sentence. */
  readonly goal?: string | undefined;
  readonly ruleReminder?: string | undefined;
  /**
   * Why a game of another game than the one opened is shown, while it is
   * unfinished: said on the lobby, and in the game menu while it is played.
   * Never on the board, whose notices are drawn over it.
   */
  readonly otherGame?: JSX.Element | undefined;
  /** Quick-start bot presets shown above the bot setup options. */
  readonly presets?: JSX.Element | undefined;
  /** Set when the person may not watch this space's games. */
  readonly denial?: DenialView | undefined;
  /** The game's stage: nobody navigates it. A game asked for from outside the space is `opening` until it starts. */
  readonly phase: FramePhase;
  /** Opens the game's lesson; there for the whole of someone's first game. */
  readonly onLearn?: (() => void) | undefined;
  /** The viewer's own seat; `null` while watching. */
  readonly viewerSide: GameSide | null;
  readonly watchers: number;
  readonly connection: FrameConnection;
  /** A refused choice, in words; `''` for none. */
  readonly error: string;
  /** The game's own engine stopped; the saved score is kept. */
  readonly stopped: boolean;
  /** Starts a stopped game again from its saved score. */
  readonly onReopen?: (() => void) | undefined;
  /** `null` with no game. */
  readonly status: FrameStatus | null;
  /** May create a game (before there is one). */
  readonly canCreate: boolean;
  readonly quickStart: boolean;
  readonly onShare?: (() => void) | undefined;
  readonly entry?:
    | {
        clock: boolean;
        local: boolean;
        levels: readonly BotDifficulty[];
      }
    | undefined;
  readonly sides: readonly GameSide[];
  /**
   * The other people in the space, each one press from a game with them,
   * before any game; `null` when the viewer may not open a table and
   * invite to it.
   */
  readonly opponents: readonly FrameInvitee[] | null;
  /** The host and the viewer, while the viewer waits for a game to be opened. */
  readonly waiting?: readonly FrameWaitingPerson[] | undefined;
  /** While the game is set up. */
  readonly setup: FrameSetup | null;
  /** The seats around the board once the game is played. */
  readonly table: FrameTable;
  readonly play: FramePlay;
  /** Private setup during the opening phase of play; `null` once play moves on. */
  readonly playSetup?: FramePlaySetup | null | undefined;
  /** Once the game is over. */
  readonly result: FrameResult | null;
  readonly next: FrameNext;
  readonly record: FrameRecord | null;
  /** The companion beside a game against a bot; absent where there is none. */
  readonly companion?: FrameCompanion | null | undefined;
  /** The companion's review of a finished game; absent where there is none. */
  readonly companionReview?: CompanionReview | null | undefined;
  /** The game's own board and its controls; the only part the game draws. */
  readonly board?: JSX.Element;
  readonly canFlip?: boolean | undefined;
  /** The game's own private setup board, while the viewer arranges theirs. */
  readonly setupBoard?: JSX.Element;
  readonly playfield?: PlayfieldKind | undefined;
  readonly boardState?: SessionPosition | undefined;
  readonly people?: FramePeople | undefined;
  /** Every choice about the game, as the room accepts it. */
  readonly onChoose: (input: GameSessionInput) => Promise<void>;
  readonly onReady: () => Promise<void>;
  readonly onStartTable?: (() => Promise<void>) | undefined;
  /**
   * One press to a game against bots: creates the game when there is none
   * to start, makes its creator ready and starts it.
   */
  readonly onStartBots: (level?: BotDifficulty) => Promise<void>;
  /**
   * One press to a game with a person of the space: opens a table and
   * invites them to its open seat.
   */
  readonly onChallenge: (
    person?: string,
    settings?: FriendSettings
  ) => Promise<void>;
  readonly onRandomSetup: () => Promise<void>;
  readonly onChooseSetup?: (() => Promise<void>) | undefined;
  /** Put the finished game away: the result's way out when no next game starts. */
  readonly onBack: () => void;
  /** Resigning and cancelling, asked from outside the view too. */
  readonly confirm?: FrameConfirm | undefined;
};

export type FramePlaceProps = GameSessionScreenViewProps & {
  readonly mode: PlayMode;
  /** Ask to resign or cancel: confirmed over whichever screen is shown. */
  readonly onConfirm: (operation: FrameConfirmOperation) => void;
};

export type FramePlayProps = FramePlaceProps & {
  /** The moves, over the Play screen until closed. */
  readonly onOpenMoves: () => void;
};
