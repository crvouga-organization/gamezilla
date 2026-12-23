import { expect, test } from 'bun:test';
import {
  OUTBOX_DRAIN_ROUND_LEASE_MS,
  runOutboxDrainRound,
} from '@pkgs/outbox-shared-ts/drain-round';
import { openDueWork } from './due-work-fixture';
import { interceptClient } from './intercept-client';

function deferred() {
  let release = (): void => undefined;
  const done = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { done, release };
}

// regression: outbox-drain-rounds-overlap
test('a scheduled round that starts while another is running skips without draining', async () => {
  const h = await openDueWork();
  try {
    const rounds: string[] = [];
    const first = await runOutboxDrainRound(h.deps, async () => {
      rounds.push('first');
      const overlapping = await runOutboxDrainRound(h.deps, () => {
        rounds.push('overlapping');
        return Promise.resolve(1);
      });
      expect(overlapping).toEqual({ ran: false });
      return 2;
    });
    expect(first).toEqual({ ran: true, value: 2 });
    const next = await runOutboxDrainRound(h.deps, () => {
      rounds.push('next');
      return Promise.resolve(3);
    });
    expect(next).toEqual({ ran: true, value: 3 });
    expect(rounds).toEqual(['first', 'next']);
  } finally {
    await h.db.disconnect();
  }
});

test('a failed round releases the schedule and still reports its failure', async () => {
  const h = await openDueWork();
  try {
    await expect(
      runOutboxDrainRound(h.deps, () =>
        Promise.reject(new Error('drain failed'))
      )
    ).rejects.toThrow('drain failed');
    expect(await runOutboxDrainRound(h.deps, () => Promise.resolve(1))).toEqual(
      {
        ran: true,
        value: 1,
      }
    );
  } finally {
    await h.db.disconnect();
  }
});

test('a crashed round holds the schedule only until its lease expires', async () => {
  const h = await openDueWork();
  try {
    const started = deferred();
    const stuck = deferred();
    const crashed = runOutboxDrainRound(h.deps, () => {
      started.release();
      return stuck.done;
    });
    await started.done;
    h.advance(OUTBOX_DRAIN_ROUND_LEASE_MS - 1);
    expect(await runOutboxDrainRound(h.deps, () => Promise.resolve(1))).toEqual(
      {
        ran: false,
      }
    );
    h.advance(1);
    const tookOver = deferred();
    const takeover = deferred();
    const successor = runOutboxDrainRound(h.deps, async () => {
      tookOver.release();
      await takeover.done;
      return 2;
    });
    await tookOver.done;
    stuck.release();
    expect(await crashed).toEqual({ ran: true, value: undefined });
    expect(await runOutboxDrainRound(h.deps, () => Promise.resolve(3))).toEqual(
      {
        ran: false,
      }
    );
    takeover.release();
    expect(await successor).toEqual({ ran: true, value: 2 });
    expect(await runOutboxDrainRound(h.deps, () => Promise.resolve(4))).toEqual(
      {
        ran: true,
        value: 4,
      }
    );
  } finally {
    await h.db.disconnect();
  }
});

test('a failed reconciliation check releases the round without advancing its watermark', async () => {
  const h = await openDueWork();
  try {
    h.register(['ping-worker']);
    let checking = false;
    const db = interceptClient(h.db, () => () => {
      if (checking) {
        checking = false;
        throw new Error('reconciliation check failed');
      }
    });
    let since = 0;
    await expect(
      runOutboxDrainRound({ ...h.deps, db }, (round) => {
        since = round.reconcileSinceMs;
        checking = true;
        return Promise.resolve();
      })
    ).rejects.toThrow('reconciliation check failed');
    expect(
      await runOutboxDrainRound(h.deps, (round) =>
        Promise.resolve(round.reconcileSinceMs)
      )
    ).toEqual({ ran: true, value: since });
  } finally {
    await h.db.disconnect();
  }
});
