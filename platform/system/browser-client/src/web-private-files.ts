// @io-wall-ok storage
import { maybeMissing } from './maybe-missing';

export function webPrivateFiles():
  | (() => Promise<FileSystemDirectoryHandle>)
  | null {
  if (typeof navigator === 'undefined') return null;
  const storage = maybeMissing(navigator.storage);
  return typeof storage?.getDirectory === 'function'
    ? () => storage.getDirectory()
    : null;
}

export function hasExclusiveFileHandles(): boolean {
  return (
    webPrivateFiles() !== null &&
    typeof FileSystemFileHandle !== 'undefined' &&
    'createSyncAccessHandle' in FileSystemFileHandle.prototype
  );
}

export async function keepsPrivateFiles(): Promise<boolean> {
  const open = webPrivateFiles();
  if (open === null) return false;
  return open().then(
    () => true,
    () => false
  );
}
