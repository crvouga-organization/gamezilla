import type { MultiplayerControlArgs } from './multiplayer-device-control';

type GameCommandBaseArgs = {
  readonly spaceId?: string | undefined;
  readonly gameId: string;
  readonly requestId: string;
  readonly spaceControl?: MultiplayerControlArgs['spaceControl'];
};

export type GameCommandInput = GameCommandBaseArgs &
  (
    | { readonly kind: 'move'; readonly revision: number; readonly uci: string }
    | {
        readonly kind:
          | 'setup'
          | 'abort'
          | 'resign'
          | 'offer-draw'
          | 'accept-draw'
          | 'decline-draw'
          | 'claim-win'
          | 'claim-draw'
          | 'take-seat-back'
          | 'settle';
      }
  );
