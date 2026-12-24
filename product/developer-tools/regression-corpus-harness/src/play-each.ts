import { playReplays } from '@product/scenario-player-harness/play-replays';
import type {
  Replayed,
  RequestedReplay,
} from '@product/scenario-player-harness/replay-request';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';

export type Play<T> = RequestedReplay & { readonly subject: T };

export type Played<T> = {
  readonly subject: T;
  readonly replayed: Replayed;
};

export async function playEach<T>(
  plays: readonly Play<T>[]
): Promise<readonly Played<T>[]> {
  if (plays.length === 0) return [];
  const results = await withScratchFolder((folder) =>
    playReplays(
      plays.map(({ key, replay, fidelity }) => ({ key, replay, fidelity })),
      folder
    )
  );
  const byKey = new Map(results.map((replayed) => [replayed.key, replayed]));
  return plays.map(({ key, subject }) => {
    const replayed = byKey.get(key);
    if (replayed === undefined) throw new Error(`${key} was not played`);
    return { subject, replayed };
  });
}
