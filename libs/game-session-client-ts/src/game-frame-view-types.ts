import type { Commentary } from '@pkgs/game-companion-client-ts/guidance';
import type {
  NextActor,
  TurnOperation,
} from '@pkgs/game-ui-client-ts/game-command';
import type {
  GamePlayerState,
  GameSeatStat,
  Participant,
} from '@pkgs/game-ui-client-ts/participants';
import type {
  GameOptionGroup,
  GameOutlineStep,
} from '@pkgs/turn-game-shared-ts/game-frame';
import type {
  BotDifficulty,
  GameSide,
} from '@pkgs/turn-game-shared-ts/game-rules';
import type { PortraitPurpose } from '@pkgs/ui-semantic-client-ts/semantic-identity';
import type { JSX } from '@solidjs/web';
import type { FrameStartReason } from './game-frame-start-reason';

export type FramePhase =
  | 'none'
  | 'configuring'
  | 'active'
  | 'completed'
  | 'cancelled';

export type FrameHolder =
  | { readonly kind: 'person' | 'invitation'; readonly person: string }
  | { readonly kind: 'bot'; readonly level?: BotDifficulty | undefined }
  | { readonly kind: 'local' | 'open' | 'closed' };

export type FramePeople = {
  readonly name?:
    | ((person: string, player?: boolean) => JSX.Element)
    | undefined;
  readonly avatar?:
    | ((person: string, purpose: PortraitPurpose) => JSX.Element)
    | undefined;
};

export type FrameClock = { readonly value: string; readonly active: boolean };

export type FrameSeat = {
  readonly side: GameSide;
  readonly sideLabel: string;
  readonly holder: FrameHolder;
  readonly plainName: string;
  readonly participant: Participant;
  readonly clock: FrameClock | null;
};

export type FramePlaySeat = FrameSeat & {
  readonly stat: GameSeatStat | null;
  readonly state: GamePlayerState | null;
  readonly standIn: boolean;
  readonly committed: boolean;
  readonly choosing: boolean;
  readonly facts: readonly string[];
  readonly deciding: boolean;
  readonly reclaim: boolean;
  readonly onPress?: (() => void) | undefined;
};

export type FrameTable = {
  readonly shape: 'strip' | 'rail' | 'none' | 'board';
  readonly near: FramePlaySeat | null;
  readonly others: readonly FramePlaySeat[];
};

export type FrameInvitee = {
  readonly person: string;
  readonly plainName: string;
  readonly disabled: boolean;
};

export type FrameSeatChoices = {
  readonly localPlayers: boolean;
  readonly bots: boolean;
  readonly difficulties: readonly BotDifficulty[];
  readonly difficulty: BotDifficulty | undefined;
  readonly invitees: readonly FrameInvitee[] | null;
};

type FrameInvitation = {
  readonly mine: boolean;
  readonly inviter: string;
  readonly inviterName: string;
  readonly canAnswer: boolean;
  readonly canRevoke: boolean;
};

export type FrameSetupSeat = FrameSeat & {
  readonly reserved?: boolean;
  readonly host: boolean;
  readonly visiting: boolean;
  readonly own: boolean;
  readonly ready: boolean;
  readonly invitation: FrameInvitation | null;
  readonly canSit: boolean;
  readonly canLeave: boolean;
  readonly choices: FrameSeatChoices | null;
};

export type FrameOptions = {
  readonly players: {
    readonly count: number;
    readonly min: number;
    readonly max: number;
  } | null;
  readonly groups: readonly GameOptionGroup[];
  readonly position: string;
  readonly editable: boolean;
  readonly clock: {
    readonly fixedSeats?: boolean;
    readonly minutes: number;
    readonly increment: number;
  } | null;
};

export type FrameStart = {
  readonly reason: FrameStartReason | null;
  readonly hostStarts: boolean;
  readonly readiness: {
    readonly ready: boolean;
    readonly blocked: boolean;
  } | null;
  readonly canStart: boolean;
};

export type FrameSetup = {
  readonly viewerNotice: string | null;
  readonly takeSeat: GameSide | null;
  readonly seats: readonly FrameSetupSeat[];
  readonly options: FrameOptions | null;
  readonly start: FrameStart;
};

export type FramePlaySetup = {
  readonly showBoard: boolean;
  readonly choosing: boolean;
  readonly complete: boolean;
  readonly ready: boolean;
  readonly allReady: boolean;
  readonly locked: boolean;
  readonly manyPlayers: boolean;
};

export type FrameStatus = {
  readonly lineup: string;
  readonly description: string;
  readonly plainTurn: boolean;
  readonly actor: NextActor;
  readonly ready: boolean;
  readonly sending: boolean;
  readonly minutes: number;
  readonly increment: number;
  readonly target?: string | undefined;
};

export type FrameConnection = 'online' | 'offline-local' | 'needed' | 'waiting';

export type FramePlay = {
  readonly drawOffered: boolean;
  readonly drawOfferer?: {
    readonly person: string;
    readonly plainName: string;
  } | null;
  readonly away: {
    readonly person: string;
    readonly plainName: string;
    readonly twoSided: boolean;
  } | null;
  readonly offerAgainLater: boolean;
  readonly canOfferDraw: boolean;
  readonly canAnswerDraw: boolean;
  readonly canClaimWin: boolean;
  readonly canTakeBack?: boolean;
  readonly botTakeback?: boolean;
  readonly undo?:
    | {
        readonly action: 'request' | 'answer' | 'withdraw' | 'waiting';
        readonly ply: number;
        readonly accepted: number;
        readonly total: number;
      }
    | undefined;
  readonly canResign: boolean;
  readonly heldOfferDraw: boolean;
  readonly heldResign: boolean;
  readonly canCancel: boolean;
  readonly boardActions: readonly TurnOperation[];
  readonly sessionActions: readonly TurnOperation[];
};

export type FrameCompanion = {
  readonly line: Commentary | null;
  readonly canHint: boolean;
  readonly onHint: () => void;
};

export type FrameStanding = {
  readonly id: GameSide;
  readonly place: number;
  readonly name: string;
  readonly holder: FrameHolder;
  readonly score: string | null;
  readonly you: boolean;
  readonly testId: string;
  readonly readiness: {
    readonly label: string;
    readonly ready: boolean;
  } | null;
};

export type FrameResult = {
  readonly headline: string;
  readonly team?: boolean;
  /** The game stopped before it was decided: nobody won, and the places show where it stood. */
  readonly stopped?: boolean | undefined;
  readonly reason?: string | null | undefined;
  readonly note: string | null;
  readonly scoreLabel: string | null;
  readonly standings: readonly FrameStanding[];
};

/** Where the people who played stand on playing again. */
export type FrameRematch = {
  readonly state: 'offer' | 'offered' | 'answer' | 'declined' | 'left';
  /** Who asked, declined or left; empty until someone does. */
  readonly by: string;
  readonly agreed: number;
  readonly total: number;
};

export type FrameNext = {
  readonly plays: boolean;
  readonly canCreate: boolean;
  readonly reviewable: boolean;
  /** `null` for someone who did not play, or a game that never began. */
  readonly rematch: FrameRematch | null;
  /** The way back to a tournament's standings, after one of its games. */
  readonly standings?: (() => void) | undefined;
};

export type FrameMover = Pick<FrameSeat, 'sideLabel' | 'participant'>;

export type FrameRecord = {
  readonly earlier: readonly string[];
  readonly selection: string;
  readonly turns: boolean;
  readonly moves: readonly string[];
  readonly perTurn: number;
  readonly movers: readonly FrameMover[];
  readonly moveHeading?: string | undefined;

  readonly displayedPly: number;
  readonly error: string;
  readonly history: boolean;
  readonly outline?: readonly GameOutlineStep[] | undefined;
};
