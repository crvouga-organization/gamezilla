import { tabStorageArea } from '@platform/browser-client/web-storage-area';
import {
  type CarriedScroll,
  carriedScroll,
} from '@platform/ui-semantic-client/semantic-scroll';
import { technicalKey } from '@product/product-identity-shared/technical-names';

type ScrollStorage = {
  readonly get: (key: string) => string | null | undefined;
  readonly set: (key: string, value: string) => void;
  readonly remove: (key: string) => void;
};

function positionsIn(text: string): readonly (readonly [string, number])[] {
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry: unknown) => {
      if (!Array.isArray(entry)) return [];
      const [screen, top]: readonly unknown[] = entry;
      return typeof screen === 'string' && typeof top === 'number'
        ? [[screen, top] as const]
        : [];
    });
  } catch {
    return [];
  }
}

export function createKeptScroll(
  storage: ScrollStorage,
  key: string,
  scroll: Pick<CarriedScroll, 'carry' | 'positions'>,
  onFirstTouch: (run: () => void) => void
) {
  return {
    keep: (): void => storage.set(key, JSON.stringify(scroll.positions())),
    restore: (): void => {
      const kept = storage.get(key);
      if (!kept) return;
      storage.remove(key);
      scroll.carry(positionsIn(kept));
      onFirstTouch(() => scroll.carry([]));
    },
  };
}

export const keptScroll = createKeptScroll(
  tabStorageArea,
  technicalKey('live-update-scroll', ':'),
  carriedScroll,
  (run) => {
    const touched = new AbortController();
    const { signal } = touched;
    for (const event of ['pointerdown', 'wheel', 'keydown', 'touchstart'])
      addEventListener(
        event,
        () => {
          touched.abort();
          run();
        },
        { capture: true, passive: true, signal }
      );
  }
);
