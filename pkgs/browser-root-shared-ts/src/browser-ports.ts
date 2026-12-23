import type { PageLifecycle } from './page-lifecycle';
import type { StorageAreaPort } from './storage-area';
import type { TabChannels } from './tab-channels';
import type { TabLocks } from './tab-locks';

export type BrowserPorts = {
  readonly deviceArea: StorageAreaPort;
  readonly tabArea: StorageAreaPort;
  readonly locks: TabLocks | null;
  readonly channels: TabChannels | null;
  readonly page: PageLifecycle;
};
