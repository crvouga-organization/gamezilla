import { isHeldByNewOwner } from '@platform/sync-engine-shared/owner-changes';
import { localQueryDb } from '@platform/sync-engine-snapshots-client/local-scope-hash';
import { ensureMissingEntitySnapshots } from './subscription-cache-keys';
import type {
  SubscriptionSweepContext,
  SweepEntry,
} from './subscription-runtime-sweep';
import { markSweepFirst } from './sweep-answers';

type DeviceAnswerContext = Pick<
  SubscriptionSweepContext,
  | 'db'
  | 'queryRegistry'
  | 'getMergeDeps'
  | 'activity'
  | 'isRunning'
  | 'onScopeSettled'
>;

async function judge(ctx: DeviceAnswerContext, entry: SweepEntry) {
  const { generation } = entry;
  const contract = ctx.queryRegistry?.[entry.spec.name];
  const { actorId } = ctx.getMergeDeps().env;
  const held = await isHeldByNewOwner(
    contract,
    { db: localQueryDb(ctx.db), env: { actorId } },
    entry.spec.params
  );
  return { entry, generation, contract, held };
}

export async function answerFromDevice(
  ctx: DeviceAnswerContext,
  active: readonly SweepEntry[]
): Promise<readonly SweepEntry[]> {
  const judged = await Promise.all(active.map((entry) => judge(ctx, entry)));
  const open = judged.filter((item) => !item.held).map((item) => item.entry);
  await ensureMissingEntitySnapshots(
    ctx.db,
    judged.filter((item) => item.entry.watchers > 0 && item.held),
    ctx.getMergeDeps().env.now().toISOString()
  );
  if (!ctx.isRunning()) return [];
  for (const { entry, generation, held } of judged) {
    if (entry.stopped || entry.generation !== generation) continue;
    if (!held && entry.watchers > 0) continue;
    if (held) ctx.activity.succeeded(entry.scope);
    else entry.leftUnasked ||= !entry.firstDone;
    markSweepFirst(entry);
    ctx.onScopeSettled?.(entry.scope);
  }
  return open;
}
