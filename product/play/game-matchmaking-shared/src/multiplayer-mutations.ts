import { chooseMultiplayerSetupMutation } from './choose-multiplayer-setup-mutation';
import {
  findNewOpponentMutation,
  findOpponentMutation,
} from './find-opponent-mutation';
import {
  dismissMultiplayerResultNoticeMutation,
  reportOpponentMutation,
} from './match-result-mutations';
import {
  claimDrawMutation,
  claimWinMutation,
  takeSeatBackMutation,
} from './multiplayer-absence-mutations';
import { takeMultiplayerDeviceControlMutation } from './multiplayer-device-control';
import {
  acceptMultiplayerDrawMutation,
  declineMultiplayerDrawMutation,
  offerMultiplayerDrawMutation,
} from './multiplayer-draw-mutations';
import {
  acceptMultiplayerRematchMutation,
  declineMultiplayerRematchMutation,
  offerMultiplayerRematchMutation,
} from './multiplayer-rematch';
import { playMultiplayerMoveMutation } from './play-multiplayer-move-mutation';
import { preparedOpponentSearchMutation } from './prepared-opponent-search';
import {
  abortMultiplayerMutation,
  resignMultiplayerMutation,
} from './quit-match-mutations';
import { renewOpponentSearchMutation } from './search-projection';
import { settleMultiplayerClockMutation } from './settle-multiplayer-clock-mutation';
import {
  stopFindingOpponentMutation,
  takeControlAndStopOpponentSearchMutation,
  withdrawPreparedOpponentSearchMutation,
} from './stop-finding-opponent-mutation';
import { synchronizeLiveMatchMutation } from './synchronize-live-match-mutation';

export const MULTIPLAYER_MUTATIONS = [
  findOpponentMutation,
  findNewOpponentMutation,
  preparedOpponentSearchMutation,
  stopFindingOpponentMutation,
  takeControlAndStopOpponentSearchMutation,
  withdrawPreparedOpponentSearchMutation,
  renewOpponentSearchMutation,
  takeMultiplayerDeviceControlMutation,
  chooseMultiplayerSetupMutation,
  playMultiplayerMoveMutation,
  resignMultiplayerMutation,
  takeSeatBackMutation,
  claimWinMutation,
  claimDrawMutation,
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
  reportOpponentMutation,
] as const;
