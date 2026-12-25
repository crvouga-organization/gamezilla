import type { RoomServicePort } from '@platform/room-shared/room-service';
import type { AccountPrivacyContribution } from '@product/app-module-shared/account-privacy';
import { defineSubServer } from '@product/app-module-shared/server';
import { registerPrivacyConsumers } from './privacy-consumers';

export function createAccountPrivacyServer(
  contributions: readonly AccountPrivacyContribution[],
  rooms: RoomServicePort,
  exportPreparation: 'automatic' | 'on-demand' = 'automatic'
) {
  return defineSubServer({
    name: 'account-privacy',
    registerOutbox: (registry) =>
      registerPrivacyConsumers(registry, contributions, rooms, {
        exportPreparation,
      }),
  });
}
