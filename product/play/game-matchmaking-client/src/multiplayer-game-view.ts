import type { MultiplayerSide } from '@product/game-matchmaking-shared/game-state';
import type { PlayStakes } from '@product/game-matchmaking-shared/match-choice';
import type { Participant } from '@product/game-ui-client/participants';
import type { Absence } from '@product/game-ui-client/return-to-game';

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

type MultiplayerLeave = 'resign' | 'abort';
export type MultiplayerConfirm = MultiplayerLeave | 'claim-draw';

export type MatchAbsence = Absence & {
  readonly deadline: number;
  readonly due: boolean;
};

export function mayClaim(game: {
  readonly absence: MatchAbsence | null;
}): Exclude<Absence['brings'], 'forfeit'> | null {
  const absence = game.absence;
  return absence?.who === 'opponent' &&
    absence.due &&
    absence.brings !== 'forfeit'
    ? absence.brings
    : null;
}

export function mayConfirm(
  game: Pick<MultiplayerGameView, 'absence' | 'leave'>,
  kind: MultiplayerConfirm
): boolean {
  return kind === 'claim-draw' ? mayClaim(game) !== null : game.leave === kind;
}

export type ReportableOpponent = {
  readonly id: string;
  readonly side: MultiplayerSide;
  readonly name: string;
};

export type MultiplayerGameView = {
  readonly matchId: string;
  readonly watching?: boolean;
  readonly timeControl?: string | undefined;
  readonly target?: string | undefined;
  readonly players: number;
  readonly leave: MultiplayerLeave | null;
  readonly seat: 'plain' | 'kept' | 'left';
  readonly stakes?: PlayStakes | undefined;
  readonly absence: MatchAbsence | null;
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
