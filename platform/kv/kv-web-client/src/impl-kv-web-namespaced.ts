import { deviceStorageArea } from '@platform/browser-client/web-storage-area';
import type { PageLifecycle } from '@platform/browser-shared/page-lifecycle';
import type { StorageAreaPort } from '@platform/browser-shared/storage-area';
import {
  clearPrefix,
  entriesWithPrefix,
} from '@platform/browser-shared/storage-area';
import { KvImplWeb } from './impl-kv-web';

export class KvImplWebNamespaced extends KvImplWeb {
  constructor(
    namespace: string,
    area: StorageAreaPort = deviceStorageArea,
    page: Pick<PageLifecycle, 'onReturn'> | null = null
  ) {
    super(`${namespace}.`, area, page);
  }
}

export function clearNamespacedKvWeb(namespace: string): void {
  if (deviceStorageArea.isAvailable())
    clearPrefix(deviceStorageArea, `${namespace}.`);
}

export function dumpNamespacedKvWeb(namespace: string): Record<string, string> {
  if (!deviceStorageArea.isAvailable()) return {};
  return entriesWithPrefix(deviceStorageArea, `${namespace}.`);
}
