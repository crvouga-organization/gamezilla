import {
  deviceStorageArea,
  tabStorageArea,
} from '@platform/browser-client/web-storage-area';
import {
  clearPrefix,
  entriesWithPrefix,
  type StorageArea,
} from '@platform/browser-shared/storage-area';
import {
  clearNamespacedKvWeb,
  dumpNamespacedKvWeb,
} from '@platform/kv-web-client/impl-kv-web-namespaced';
import { clearNamespacedWebSecureStorage } from '@platform/secure-storage-web-client/impl-web';
import { clearNamespacedAuthClientStorage } from '@platform/sign-in-inhouse-client/bearer-token-storage-web';

export type ClientStorageSnapshot = {
  readonly local: Record<string, string>;
  readonly session: Record<string, string>;
};

function dumpStoragePrefix(
  area: StorageArea,
  namespace: string
): Record<string, string> {
  return entriesWithPrefix(area, `${namespace}.`);
}

function writeStoragePrefix(
  area: StorageArea,
  namespace: string,
  entries: Readonly<Record<string, string>>
): void {
  for (const [rel, value] of Object.entries(entries)) {
    area.set(`${namespace}.${rel}`, value);
  }
}

export function dumpProductHarnessClientStorage(
  namespace: string
): ClientStorageSnapshot {
  return {
    local: dumpNamespacedKvWeb(namespace),
    session: dumpStoragePrefix(tabStorageArea, namespace),
  };
}

export function dumpProductHarnessClientDurable(
  namespace: string
): Record<string, string> {
  return {
    ...dumpNamespacedKvWeb(namespace),
    ...dumpStoragePrefix(tabStorageArea, namespace),
  };
}

export function clearProductHarnessClientDurable(namespace: string): void {
  clearNamespacedKvWeb(namespace);
  clearNamespacedAuthClientStorage(namespace);
  clearNamespacedWebSecureStorage(namespace);
  clearPrefix(tabStorageArea, `${namespace}.`);
}

export function restoreProductHarnessClientStorage(
  namespace: string,
  snapshot: ClientStorageSnapshot
): void {
  clearProductHarnessClientDurable(namespace);
  writeStoragePrefix(deviceStorageArea, namespace, snapshot.local);
  writeStoragePrefix(tabStorageArea, namespace, snapshot.session);
}

export function restoreProductHarnessClientDurable(
  namespace: string,
  entries: Record<string, string>
): void {
  clearProductHarnessClientDurable(namespace);
  writeStoragePrefix(deviceStorageArea, namespace, entries);
}
