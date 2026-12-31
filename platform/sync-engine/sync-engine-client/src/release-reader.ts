import type { ReleasedAnswers } from '@platform/sync-engine-results-shared/released-answers';
import type { ServerDemand } from '@platform/sync-engine-snapshots-client/server-demand';
import type { PostQueries } from '@platform/sync-engine-wire-client/query-wire-response';
import { baseQueryItem } from './subscription-cache-keys';
import type {
  SubscriptionSweepContext,
  SweepEntry,
} from './subscription-runtime-sweep';
import { runSubscriptionSweep } from './subscription-runtime-sweep';
import { isHttpNetworkError } from './sweep-answers';

type ReleaseReaderOptions = {
  readonly released: ReleasedAnswers | undefined;
  readonly demand: ServerDemand;
  readonly isOnline: () => boolean;
  readonly context: (postQueries: PostQueries) => SubscriptionSweepContext;
};

export type ReleaseReader = {
  readonly ask: (open: readonly SweepEntry[]) => void;
  readonly savesDone: () => Promise<void>;
};

const unanswered = (entry: SweepEntry): boolean => !entry.firstDone;

function needServerFor(
  options: ReleaseReaderOptions,
  open: readonly SweepEntry[]
): void {
  const wanted = open.find((entry) => entry.watchers > 0 && !entry.stopped);
  if (wanted === undefined || !options.isOnline()) return;
  options.demand.need(`query:${wanted.spec.name}`);
}

async function saveReleased(
  options: ReleaseReaderOptions,
  ctx: SubscriptionSweepContext,
  answered: readonly SweepEntry[]
): Promise<void> {
  try {
    await runSubscriptionSweep(ctx, answered);
  } catch (error) {
    if (!ctx.isRunning()) return;
    if (!isHttpNetworkError(error)) ctx.onError(error);
    needServerFor(options, answered.filter(unanswered));
  }
}

async function readRelease(
  options: ReleaseReaderOptions,
  released: ReleasedAnswers,
  open: readonly SweepEntry[],
  saves: Set<Promise<void>>
): Promise<void> {
  const ctx = {
    ...options.context((requests) =>
      Promise.all(requests.map((request) => released.answer(request)))
    ),
    onSynced: () => undefined,
    positions: undefined,
  };
  const found = await Promise.all(
    open.map((entry) => released.has(baseQueryItem(entry.spec)))
  );
  if (!ctx.isRunning()) return;
  needServerFor(
    options,
    open.filter((_, index) => found[index] !== true)
  );
  if (options.demand.isNeeded()) return;
  const saving = saveReleased(
    options,
    ctx,
    open.filter((_, index) => found[index] === true)
  );
  saves.add(saving);
  await saving;
  saves.delete(saving);
}

export function createReleaseReader(
  options: ReleaseReaderOptions
): ReleaseReader {
  const { released, demand } = options;
  const asking = new Set<SweepEntry>();
  const saves = new Set<Promise<void>>();

  const read = async (
    release: ReleasedAnswers,
    open: readonly SweepEntry[]
  ): Promise<void> => {
    for (const entry of open) asking.add(entry);
    try {
      await readRelease(options, release, open, saves);
    } catch {
      needServerFor(options, open.filter(unanswered));
    } finally {
      for (const entry of open) asking.delete(entry);
    }
  };

  return {
    ask(open) {
      const covers = (entry: SweepEntry): boolean =>
        released?.covers(entry.spec.name) === true;
      needServerFor(
        options,
        open.filter((entry) => !covers(entry))
      );
      if (released === undefined || demand.isNeeded() || !options.isOnline())
        return;
      const unasked = open.filter(
        (entry) => covers(entry) && !asking.has(entry)
      );
      if (unasked.length > 0) void read(released, unasked);
    },
    savesDone: async () => {
      await Promise.all(saves);
    },
  };
}
