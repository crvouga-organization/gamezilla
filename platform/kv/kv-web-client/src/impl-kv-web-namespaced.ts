import { deviceStorageArea } from '@pkgs/browser-client-ts/web-storage-area';
import type { StorageArea } from '@pkgs/browser-root-shared-ts/storage-area';
import {
  clearPrefix,
  entriesWithPrefix,
} from '@pkgs/browser-root-shared-ts/storage-area';
import { KvImplWeb } from './impl-kv-web';

export class KvImplWebNamespaced extends KvImplWeb {
  constructor(namespace: string, area: StorageArea = deviceStorageArea) {
    super(`${namespace}.`, area);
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
