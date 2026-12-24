import { KvImplWeb } from '@platform/kv-web-client/impl-kv-web';
import { createNoopLogger } from '@platform/logger-shared/logger';
import { lazySingleton } from './lazy-singleton';
import {
  createOfflineNetworkController,
  type OfflineNetworkController,
} from './offline-network-controller';

export const wallOfflineNetworkController: () => OfflineNetworkController =
  lazySingleton(() =>
    createOfflineNetworkController(new KvImplWeb(), createNoopLogger())
  );
