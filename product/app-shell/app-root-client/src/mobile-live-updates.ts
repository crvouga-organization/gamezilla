import type { LiveUpdatePorts, StagedUpdate } from './live-update';
import type { Release } from './release-signal';

export type NativeUpdater = {
  readonly check: () => Promise<unknown>;
  readonly next: () => Promise<{
    readonly id: string;
    readonly status: string;
  } | null>;
  readonly restart: () => Promise<void>;
};

const RECHECK_MS = 5 * 60_000;
const ARRIVAL_MS = 3 * 60_000;

export function createMobileUpdateFinder(ports: {
  readonly updater: NativeUpdater;
  readonly release: () => Promise<Release | undefined>;
  readonly commit: string;
  readonly now: () => number;
}): LiveUpdatePorts['find'] {
  const { updater, commit, now } = ports;
  let announced: { readonly commit: string; readonly at: number } | undefined;
  let checkedAt = -Infinity;

  const isDue = async (): Promise<boolean> => {
    const release = await ports.release().catch(() => undefined);
    if (release && release.commit !== announced?.commit)
      announced = { commit: release.commit, at: now() };
    return (
      now() - checkedAt >= RECHECK_MS ||
      (announced !== undefined &&
        announced.commit !== commit &&
        now() - announced.at < ARRIVAL_MS)
    );
  };

  return async (): Promise<StagedUpdate | undefined> => {
    if (await isDue()) {
      await updater.check();
      checkedAt = now();
    }
    const next = await updater.next();
    return next && next.status !== 'error'
      ? { id: next.id, apply: updater.restart }
      : undefined;
  };
}
