import { abortMultiplayerMutation } from './abort-multiplayer-mutation';
import { chooseMultiplayerSetupMutation } from './choose-multiplayer-setup-mutation';
import { claimWinMutation } from './resign-multiplayer-mutation';
import { dismissMultiplayerResultNoticeMutation } from './dismiss-result-notice-mutation';
import { findNewOpponentMutation } from './find-new-opponent-mutation';
import { findOpponentMutation } from './find-opponent-mutation';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from './multiplayer-draw-mutations';
import {
  acceptMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from './multiplayer-rematch-mutations';
import { playMultiplayerMoveMutation } from './play-multiplayer-move-mutation';
import { resignMultiplayerMutation } from './resign-multiplayer-mutation';
import { settleMultiplayerClockMutation } from './settle-multiplayer-clock-mutation';
import { stopFindingOpponentMutation } from './stop-finding-opponent-mutation';
import { synchronizeLiveMatchMutation } from './synchronize-live-match-mutation';
import { takeSeatBackMutation } from './resign-multiplayer-mutation';

export const MULTIPLAYER_MUTATIONS = [
  findOpponentMutation,
  findNewOpponentMutation,
  stopFindingOpponentMutation,
  chooseMultiplayerSetupMutation,
  playMultiplayerMoveMutation,
  resignMultiplayerMutation,
  takeSeatBackMutation,
  claimWinMutation,
  abortMultiplayerMutation,
  offerMultiplayerDrawMutation,
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerRematchMutation,
  acceptMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  settleMultiplayerClockMutation,
  synchronizeLiveMatchMutation,
  dismissMultiplayerResultNoticeMutation,
] as const;
