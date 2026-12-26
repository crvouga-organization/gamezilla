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

export function replayLanes<T>(plays: readonly Play<T>[]) {
  const isolated = plays.every(({ fidelity }) => fidelity === 'in-process');
  const lanes = Map.groupBy(plays, (_, index) => (isolated ? index % 4 : 0));
  return [...lanes.values()];
}

export async function playEach<T>(
  plays: readonly Play<T>[]
): Promise<readonly Played<T>[]> {
  const lanes = await Promise.allSettled(
    replayLanes(plays).map((lane) =>
      withScratchFolder((folder) =>
        playReplays(
          lane.map(({ key, replay, fidelity, invariant }) => ({
            key,
            replay,
            fidelity,
            ...(invariant === undefined ? {} : { invariant }),
          })),
          folder
        )
      )
    )
  );
  const results = lanes.flatMap((lane) => {
    if (lane.status === 'rejected') throw lane.reason;
    return lane.value;
  });
  const byKey = new Map(results.map((replayed) => [replayed.key, replayed]));
  return plays.map(({ key, subject }) => {
    const replayed = byKey.get(key);
    if (replayed === undefined) throw new Error(`${key} was not played`);
    return { subject, replayed };
  });
}
