// @io-wall-ok storage
import type { StorageAreaPort } from '@pkgs/browser-root-shared-ts/storage-area';

type AreaName = 'localStorage' | 'sessionStorage';

function webStorageArea(name: AreaName): StorageAreaPort {
  const open = (): Storage => {
    const area: Storage | undefined = globalThis[name];
    if (area === undefined) throw new Error(`${name} is not available`);
    return area;
  };
  return {
    isAvailable: () => typeof globalThis[name] !== 'undefined',
    get: (key) => open().getItem(key),
    set: (key, value) => open().setItem(key, value),
    remove: (key) => open().removeItem(key),
    keys: () => {
      const area = open();
      return Array.from({ length: area.length }, (_, at) => area.key(at)).filter(
        (key) => key !== null
      );
    },
    onChangeElsewhere: (hear) => {
      const changed = ({ key, storageArea }: StorageEvent): void => {
        if (key !== null && storageArea === globalThis[name]) hear(key);
      };
      globalThis.addEventListener('storage', changed);
      return () => globalThis.removeEventListener('storage', changed);
    },
  };
}

export const deviceStorageArea = webStorageArea('localStorage');
export const tabStorageArea = webStorageArea('sessionStorage');
