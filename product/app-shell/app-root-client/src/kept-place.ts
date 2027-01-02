import { tabStorageArea } from '@platform/browser-client/web-storage-area';
import { technicalKey } from '@product/product-identity-shared/technical-names';

type Place = Pick<Location, 'pathname' | 'search' | 'hash'>;
type PlaceStorage = {
  readonly get: (key: string) => string | null | undefined;
  readonly set: (key: string, value: string) => void;
  readonly remove: (key: string) => void;
};

export function createKeptPlace(storage: PlaceStorage, key: string) {
  return {
    keep: (place: Place): void =>
      storage.set(key, place.pathname + place.search + place.hash),
    take: (place: Place): string | undefined => {
      const kept = storage.get(key);
      storage.remove(key);
      return kept?.startsWith('/') &&
        !kept.startsWith('//') &&
        kept !== '/' &&
        place.pathname === '/'
        ? kept
        : undefined;
    },
  };
}

export const keptPlace = createKeptPlace(
  tabStorageArea,
  technicalKey('live-update-place', ':')
);
