import { tabStorageArea } from '@pkgs/browser-client-ts/web-storage-area';

const MARKED = 'attempted';

export type TabMark = {
  readonly isSet: () => boolean;
  readonly set: () => void;
  readonly clear: () => void;
};

export function tabMark(key: string): TabMark {
  return {
    isSet: () => tabStorageArea.get(key) === MARKED,
    set: () => tabStorageArea.set(key, MARKED),
    clear: () => tabStorageArea.remove(key),
  };
}
