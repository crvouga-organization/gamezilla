import type { BrowserPorts } from '@pkgs/browser-root-shared-ts/browser-ports';
import { webPageLifecycle } from './web-page-lifecycle';
import { deviceStorageArea, tabStorageArea } from './web-storage-area';
import { webTabChannels } from './web-tab-channels';
import { webTabLocks } from './web-tab-locks';

export function webBrowserPorts(): BrowserPorts {
  return {
    deviceArea: deviceStorageArea,
    tabArea: tabStorageArea,
    locks: webTabLocks(),
    channels: webTabChannels(),
    page: webPageLifecycle(),
  };
}
