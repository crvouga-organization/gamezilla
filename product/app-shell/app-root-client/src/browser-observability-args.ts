import type { ClientEnv } from '@product/app-env-client/client-env';
import type { OfflineNetworkController } from './offline-network-controller';

export type BrowserObservabilityArgs = {
  readonly env: ClientEnv;
  readonly offline: OfflineNetworkController;
  readonly timeOriginMs: number;
  readonly monotonicNow: () => number;
  readonly startWhen: (start: () => void) => void;
};
