import { tabStorageArea } from '@platform/browser-client/web-storage-area';
import { rescueWithNextRelease } from './rescue';

export function handleBootImportFailure(error: unknown): void {
  const normalized = error instanceof Error ? error : new Error(String(error));
  document.dispatchEvent(
    new CustomEvent('product-crash', { detail: normalized })
  );
  const recoveryKey = 'dev-startup-recovery';
  try {
    if (tabStorageArea.get(recoveryKey) === null) {
      tabStorageArea.set(recoveryKey, '1');
      location.reload();
      return;
    }
  } catch {
    rescueWithNextRelease();
    throw normalized;
  }
  rescueWithNextRelease();
  throw normalized;
}
