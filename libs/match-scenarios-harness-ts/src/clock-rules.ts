import type { Account, Ending } from './account';
import { setupPending } from './account';
import type { Clock } from './choices';

const FIRST_MOVE_MS = 30_000;
const CHOOSING_MS = 120_000;

export type Chances = (position: string, seat: number) => boolean;

function moverSeat({ seats, mover }: Account): number {
  return seats.indexOf(mover);
}

function runsFor(account: Account, clock: Clock): boolean {
  if (clock.kind === 'none' || setupPending(account)) return false;
  return clock.kind === 'days' || account.version >= account.seats.length;
}

export function timeUpAtMs(account: Account, clock: Clock): number | null {
  if (account.ending !== null || clock.kind === 'none') return null;
  const allowed = (): number => {
    if (runsFor(account, clock)) return account.leftMs[moverSeat(account)] ?? 0;
    if (!setupPending(account)) return FIRST_MOVE_MS;
    return clock.kind === 'days' ? clock.startMs : CHOOSING_MS;
  };
  return account.sinceMs + allowed();
}

function withLeft(account: Account, seat: number, ms: number): Account {
  return {
    ...account,
    leftMs: account.leftMs.map((left, at) => (at === seat ? ms : left)),
  };
}

function leftAt(
  account: Account,
  clock: Clock,
  nowMs: number
): readonly number[] {
  const { leftMs, sinceMs } = account;
  if (account.ending !== null || !runsFor(account, clock)) return leftMs;
  const mover = moverSeat(account);
  return leftMs.map((left, seat) =>
    seat === mover ? Math.max(0, left - Math.max(0, nowMs - sinceMs)) : left
  );
}

export function afterThinking(
  account: Account,
  clock: Clock,
  nowMs: number
): Account {
  const leftMs = leftAt(account, clock, nowMs);
  if (clock.kind === 'none') return account;
  if (clock.kind === 'days')
    return {
      ...account,
      leftMs: leftMs.map(() => clock.startMs),
      sinceMs: nowMs,
    };
  const gainMs = runsFor(account, clock) ? clock.gainMs : 0;
  const mover = moverSeat(account);
  return {
    ...account,
    leftMs: leftMs.map((left, seat) => (seat === mover ? left + gainMs : left)),
    sinceMs: nowMs,
  };
}

export function endedAs(account: Account, ending: Ending): Account {
  return { ...account, ending, mover: '', drawBy: [] };
}

export function leftEarly(
  account: Account,
  ending: Ending,
  { clock, nowMs }: { readonly clock: Clock; readonly nowMs: number }
): Account {
  return endedAs({ ...account, leftMs: leftAt(account, clock, nowMs) }, ending);
}

function outOfTime(account: Account, clock: Clock, canWin: Chances): Account {
  const group = account.seats.length > 2;
  const seat = moverSeat(account);
  const empty = withLeft(account, seat, 0);
  if (setupPending(account))
    return endedAs(account, { outcome: 'aborted', reason: 'setup missed' });
  if (account.version < account.seats.length)
    return group
      ? endedAs(empty, { outcome: 'draw', reason: 'first move missed' })
      : endedAs(runsFor(account, clock) ? empty : account, {
          outcome: 'aborted',
          reason: 'first move missed',
        });
  if (group) return endedAs(empty, { outcome: 'draw', reason: 'timeout' });
  const other = seat === 0 ? 1 : 0;
  return canWin(account.position, other)
    ? endedAs(empty, {
        outcome: other === 0 ? 'white' : 'black',
        reason: 'timeout',
      })
    : endedAs(empty, {
        outcome: 'draw',
        reason: 'timeout vs insufficient material',
      });
}

export function afterTime(
  account: Account,
  clock: Clock,
  { nowMs, canWin }: { readonly nowMs: number; readonly canWin: Chances }
): Account {
  const upAtMs = timeUpAtMs(account, clock);
  return upAtMs === null || nowMs < upAtMs
    ? account
    : outOfTime(account, clock, canWin);
}
