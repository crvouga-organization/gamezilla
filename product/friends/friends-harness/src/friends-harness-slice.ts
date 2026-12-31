import { FRIENDS_CLIENT } from '@product/friends-client/sub-client';
import { FRIENDS_SERVER } from '@product/friends-server/sub-server';
import { FRIENDS_SUB } from '@product/friends-shared/sub';
import type { HarnessSlice } from '@product/test-world-harness/slices';
import { askToPlay, letNobodyAskToPlay, openAskToPlay } from './ask-to-play';
import {
  openDeletedProfile,
  prepareOldDevice,
  tryDeletedDeviceJoin,
} from './deleted-device';
import {
  askFromActivity,
  completeLesson,
  hideActivity,
} from './friend-activity';
import { FRIENDS_HARNESS_ACTIONS } from './friends-actions';
import { PERSON_HARNESS_ACTIONS } from './person-actions';
import { acceptShownRequest, keepShownRequest } from './privacy-actions';
import { setupBlock } from './setup-block';

export const FRIENDS_HARNESS_SLICE: HarnessSlice = {
  name: 'friends',
  sub: FRIENDS_SUB,
  client: FRIENDS_CLIENT,
  server: () => FRIENDS_SERVER,
  actions: [
    ...FRIENDS_HARNESS_ACTIONS,
    keepShownRequest,
    acceptShownRequest,
    prepareOldDevice,
    tryDeletedDeviceJoin,
    openDeletedProfile,
    ...PERSON_HARNESS_ACTIONS,
    askToPlay,
    askFromActivity,
    completeLesson,
    hideActivity,
    openAskToPlay,
    letNobodyAskToPlay,
    setupBlock,
  ],
};
