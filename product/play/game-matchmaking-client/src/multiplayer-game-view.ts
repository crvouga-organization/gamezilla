import type { MultiplayerSide } from '@product/game-matchmaking-shared/game-state';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import type { Participant } from '@product/game-ui-client/participants';

type MultiplayerMoveShown = {
  readonly ply: number;
  readonly san: string;
  readonly numbering: string;
  readonly name: string;
  readonly participant?: Participant | undefined;
  readonly side?: Participant['side'] | undefined;
};

export type MultiplayerMovesShown = {
  readonly gameId?: string;
  readonly moves: readonly MultiplayerMoveShown[];
  readonly shownPly: number;
  readonly reviewing: { readonly after: string | null } | null;
  readonly heading?: string | undefined;
};

export type MultiplayerRecordView = {
  readonly record: string;
  readonly finalPosition: string;
};

type MultiplayerOffer = 'none' | 'offer' | 'offered' | 'answer';

type MultiplayerOfferVotes = {
  readonly agreed: number;
  readonly total: number;
};

export type MultiplayerConfirm = 'resign' | 'abort';

export type ReportableOpponent = {
  readonly id: string;
  readonly side: MultiplayerSide;
  readonly name: string;
};

export type MultiplayerGameView = {
  readonly watching?: boolean;
  readonly timeControl?: string | undefined;
  readonly target?: string | undefined;
  readonly players: number;
  readonly leave: MultiplayerConfirm | null;
  readonly seat: 'plain' | 'kept' | 'left';
  readonly stakes?: PlayStakes | undefined;
  readonly opponent: 'here' | 'away' | 'claimable';
  readonly draw: MultiplayerOffer;
  readonly drawVotes?: MultiplayerOfferVotes | undefined;
  readonly rematch: MultiplayerOffer;
  readonly rematchVotes?: MultiplayerOfferVotes | undefined;
  readonly newOpponent: boolean;
  readonly reportable: readonly ReportableOpponent[];
  readonly flip: { readonly flipped: boolean } | null;
  readonly moves: MultiplayerMovesShown | null;
  readonly record: MultiplayerRecordView | null;
};

export type MultiplayerGameCommands = {
  readonly takeSeatBack: () => Promise<void>;
  readonly claimWin: () => Promise<void>;
  readonly offerDraw: () => Promise<void>;
  readonly acceptDraw: () => Promise<void>;
  readonly declineDraw: () => Promise<void>;
  readonly offerRematch: () => Promise<void>;
  readonly acceptRematch: () => Promise<void>;
  readonly declineRematch: () => Promise<void>;
  readonly newOpponent: () => Promise<void>;
  readonly report: (userId: string) => Promise<void>;
  readonly ask: (kind: MultiplayerConfirm) => void;
  readonly flip: () => void;
  readonly chooseMove: (ply: number) => void;
  readonly stepBack: () => void;
  readonly stepForward: () => void;
  readonly goToStart: () => void;
  readonly returnToCurrent: () => void;
  readonly copy: (text: string) => Promise<void>;
};
