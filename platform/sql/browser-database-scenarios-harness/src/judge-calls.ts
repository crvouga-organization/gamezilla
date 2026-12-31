import { breakRule } from '@platform/storage-scenarios-harness/kept-contracts';
import type { AppPage, Call, World } from './browser-world';
import { noteTroubles, RECOVERS_WITHIN_MS } from './calm';

const ANSWERS_WITHIN_MS = 5_000;

const now = ({ session }: World): number => session.ports.clock.now();

export function newCall(
  world: World,
  asked: Pick<Call, 'what' | 'progress'>
): Call {
  noteTroubles(world);
  const askedAt = now(world);
  return { ...asked, askedAt, isPromised: askedAt >= world.calm.from };
}

function wasLostWithItsTab(world: World, call: Call): boolean {
  const { leftAt, killedAt } = world.calm;
  const isRecent = (at: number | null): boolean =>
    at !== null && now(world) - at < RECOVERS_WITHIN_MS;
  const progress = call.progress();
  if (progress === 'sent') return isRecent(killedAt);
  return progress === 'begun' && isRecent(leftAt);
}

const isStillPromised = ({ calm }: World, call: Call): boolean =>
  call.isPromised && call.askedAt >= calm.from;

export function judgeFailure(
  world: World,
  { id, view }: AppPage,
  call: Call,
  error: unknown
): void {
  if (!isStillPromised(world, call) || view.isLeaving) return;
  if (wasLostWithItsTab(world, call)) return;
  breakRule(
    world.findings,
    'served',
    `${call.what} on page ${String(id)} failed with ${String(error)}`
  );
}

export function judgeWaiting(
  world: World,
  { id, view }: AppPage,
  call: Call
): void {
  const waitsSince = Math.max(call.askedAt, world.calm.leftAt ?? 0);
  const waitedMs = now(world) - waitsSince;
  if (waitedMs <= ANSWERS_WITHIN_MS || view.isLeaving) return;
  if (!isStillPromised(world, call)) return;
  breakRule(
    world.findings,
    'served',
    `${call.what} on page ${String(id)} waited for ${String(waitedMs)} ms`
  );
}
