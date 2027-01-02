import { createFileArrivals } from '@platform/async-shared/arriving-files';
import { deliverPartsThrough } from '@platform/async-shared/deferred';
import type { Rng } from '@platform/test-runtime-shared/rng';
import type { Session } from '@platform/test-runtime-shared/runtime-types';

const SOONEST_MS = 5;
const USUALLY_WITHIN_MS = 150;
const LATEST_MS = 1_500;
const SLOW_SHARE = 0.1;
const IMPORTED = /import\(\s*["'`]([^"'`]+)["'`]/;

function travelMs(rng: Rng): number {
  const slowest = rng.next() < SLOW_SHARE ? LATEST_MS : USUALLY_WITHIN_MS;
  return SOONEST_MS + Math.floor(rng.next() * (slowest - SOONEST_MS));
}

export type AppParts = {
  readonly loseFiles: () => void;
  readonly bringFiles: () => void;
};

export function deliverAppParts(
  { ports: { rng, timers }, onDispose }: Pick<Session, 'onDispose' | 'ports'>,
  onRequest: (lost: boolean) => void
): AppParts {
  const travels = rng.fork('app parts');
  let losing = false;
  let unnamed = 0;
  const arrives = createFileArrivals({
    timers,
    monotonicNow: () => 0,
    isHere: () => false,
    prepare: () => undefined,
    request: async () => {
      const takesMs = travelMs(travels);
      await new Promise<void>((resolve) => {
        timers.setTimeout(resolve, takesMs);
      });
      onRequest(losing);
      if (losing) throw new TypeError('Failed to fetch');
      return {
        ok: true,
        status: 200,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
      };
    },
  });
  const nameOf = (wanted: () => Promise<unknown>): string => {
    const name = IMPORTED.exec(String(wanted))?.[1];
    if (name !== undefined) return name;
    unnamed += 1;
    return `part ${String(unnamed)}`;
  };
  onDispose(
    deliverPartsThrough({
      bring: async (fetchPart, wanted) => {
        await arrives(nameOf(wanted));
        return fetchPart();
      },
    })
  );
  return {
    loseFiles: () => {
      losing = true;
    },
    bringFiles: () => {
      losing = false;
    },
  };
}
