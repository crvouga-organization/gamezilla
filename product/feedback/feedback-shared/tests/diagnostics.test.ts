import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { collectDiagnostics } from '@product/feedback-shared/diagnostics';

// regression: feedback-optional-context-budget
test('details that together pass the budget are marked missing, not sent', async () => {
  const { timers } = createHarnessClock();
  const details = await collectDiagnostics(
    [
      { name: 'small', collect: () => ({ ok: true }) },
      { name: 'wide', collect: () => 'é'.repeat(400) },
      { name: 'after', collect: () => ({ ok: true }) },
    ],
    timers,
    1000,
    500
  );
  expect(details).toEqual([
    { name: 'small', status: 'available', value: { ok: true } },
    {
      name: 'wide',
      status: 'unavailable',
      reason: 'Diagnostic budget exceeded',
    },
    { name: 'after', status: 'available', value: { ok: true } },
  ]);
});

test('a detail that never answers is given up on at the deadline', async () => {
  const { clock, timers } = createHarnessClock();
  let cancelled = false;
  const collecting = collectDiagnostics(
    [
      {
        name: 'stuck',
        collect: (signal) => {
          signal.addEventListener('abort', () => {
            cancelled = true;
          });
          return new Promise(() => undefined);
        },
      },
      { name: 'quick', collect: () => 1 },
    ],
    timers,
    1500
  );
  await new Promise((resolve) => setImmediate(resolve));
  clock.advance(1500);
  expect(await collecting).toEqual([
    { name: 'stuck', status: 'unavailable', reason: 'Timed out' },
    { name: 'quick', status: 'available', value: 1 },
  ]);
  expect(cancelled).toBe(true);
});

test('a detail that fails or cannot be written down is marked missing', async () => {
  const { timers } = createHarnessClock();
  const circular: Record<string, unknown> = {};
  circular['self'] = circular;
  const details = await collectDiagnostics(
    [
      {
        name: 'throws',
        collect: () => {
          throw new Error('no');
        },
      },
      { name: 'circular', collect: () => circular },
      { name: 'nothing', collect: () => undefined },
    ],
    timers,
    1000
  );
  expect(details.map((detail) => detail.status)).toEqual([
    'unavailable',
    'unavailable',
    'unavailable',
  ]);
});

test('the exact UTF-8 budget includes the escaped wrapper and a normalized provider value', async () => {
  const { timers } = createHarnessClock();
  const name = 'é"🦦';
  const value = { nested: ['emoji 🦦', null, 23] };
  const detail = { name, status: 'available' as const, value };
  const bytes = new TextEncoder().encode(JSON.stringify(detail)).byteLength;
  const providers = [{ name, collect: () => ({ toJSON: () => value }) }];
  expect(await collectDiagnostics(providers, timers, 100, bytes)).toEqual([
    detail,
  ]);
  expect(await collectDiagnostics(providers, timers, 100, bytes - 1)).toEqual([
    { name, status: 'unavailable', reason: 'Diagnostic budget exceeded' },
  ]);
});

test('late providers never serialize their result after a timeout', async () => {
  const { timers, clock } = createHarnessClock();
  const pending = Promise.withResolvers<unknown>();
  let reads = 0;
  const collecting = collectDiagnostics(
    [{ name: 'late', collect: () => pending.promise }],
    timers,
    100
  );
  await Promise.resolve();
  clock.advance(100);
  expect(await collecting).toEqual([
    { name: 'late', status: 'unavailable', reason: 'Timed out' },
  ]);
  pending.resolve({
    toJSON() {
      reads++;
      return 'ignored';
    },
  });
  await new Promise((resolve) => setImmediate(resolve));
  expect(reads).toBe(0);
});
