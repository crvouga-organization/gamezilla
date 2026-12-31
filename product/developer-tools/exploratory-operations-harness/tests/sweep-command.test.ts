import { expect, test } from 'bun:test';
import { writeJsonFile } from '@product/exploratory-testing-harness/json-files';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';
import * as z from 'zod';
import { sweepCommand } from '../src/replay-command';
import { recordedSurroundings } from './surroundings';

const sweepResult = z.object({
  candidates: z.number(),
  paired: z.number(),
  recovered: z.number(),
  confirmedPairs: z.number(),
  byPhase: z.array(z.unknown()),
  failures: z.array(z.unknown()),
});
const timedSweepResult = sweepResult
  .extend({
    confirmedDeadlines: z.number(),
    timed: z.number(),
    confirmedRaces: z.number(),
    raced: z.number(),
    fired: z.number(),
  })
  .passthrough();

test('a local sweep exposes coverage and distinguishes exhaustion, truncation and missing faults', async () => {
  await withScratchFolder(async (folder) => {
    const path = folder + '/reconcile.json';
    writeJsonFile(path, {
      target: 'storage/reconcile',
      seed: 1,
      fidelity: 'in-process',
      input: { engine: 'sqlite', mutations: [] },
      steps: [{ action: 'reconcile', args: [0, { kind: 'none' }] }],
    });
    const { surroundings, printed } = recordedSurroundings(null);
    const run = (...args: string[]) =>
      sweepCommand(['--replay', path, ...args], surroundings);
    expect(await run('--limit', '1')).toBe(2);
    expect(JSON.parse(printed[0] ?? '')).toMatchObject({
      complete: false,
      explored: 1,
      fired: 1,
    });
    expect(
      await run(
        '--fault',
        'loseReconcileCommitAnswer',
        '--phase',
        'before-ack',
        '--require-fired'
      )
    ).toBe(0);
    expect(JSON.parse(printed[1] ?? '')).toMatchObject({
      complete: true,
      skipped: 0,
      unconfirmed: 0,
      byPhase: [
        {
          action: 'loseReconcileCommitAnswer',
          phase: 'before-ack',
          fired: 1,
          recovered: 1,
        },
      ],
      failures: [],
    });
    expect(await run('--fault', 'absent')).toBe(2);
    expect(JSON.parse(printed[2] ?? '')).toMatchObject({
      candidates: 0,
      complete: false,
    });
  });
}, 30_000);

async function sweepAfterRefusedCommit(phase: 'retry' | 'recovery') {
  return withScratchFolder(async (folder) => {
    const path = folder + '/command.json';
    writeJsonFile(path, {
      target: 'commands/everybody',
      seed: 314,
      fidelity: 'in-process',
      input: { leaver: null },
      steps: [{ action: 'ensureProfile', args: ['ada', {}] }],
    });
    const { surroundings, printed } = recordedSurroundings(null);
    const status = await sweepCommand(
      [
        '--replay',
        path,
        '--fault',
        'nextCommitIsRefused',
        '--phase',
        'before-commit',
        '--then-fault',
        'nextWorkerStops',
        '--then-phase',
        phase,
        '--require-fired',
      ],
      surroundings
    );
    return { status, report: sweepResult.parse(JSON.parse(printed[0] ?? '')) };
  });
}

test('a refused commit can be followed by a worker failure on the retry', async () => {
  const { status, report } = await sweepAfterRefusedCommit('retry');
  expect(status).toBe(0);
  expect(report.confirmedPairs).toBeGreaterThan(0);
  expect(report.recovered).toBe(report.candidates);
  expect(report.byPhase).toMatchObject([
    { action: 'nextCommitIsRefused', phase: 'before-commit' },
    {
      action: 'nextWorkerStops',
      phase: 'retry',
      recovered: report.confirmedPairs,
    },
  ]);
}, 60_000);

test('a strict sweep fails when the second fault never has its phase', async () => {
  const { status, report } = await sweepAfterRefusedCommit('recovery');
  expect(status).toBe(2);
  expect(report).toMatchObject({ paired: 0, failures: [] });
}, 60_000);

test('strict sweeps require an eligible transaction to redeliver', async () => {
  await withScratchFolder(async (folder) => {
    const path = folder + '/transactions.json';
    const { surroundings, printed } = recordedSurroundings(null);
    const run = (...args: string[]) =>
      sweepCommand(['--replay', path, ...args], surroundings);
    writeJsonFile(path, {
      target: 'storage/transactions',
      seed: 1,
      fidelity: 'in-process',
      input: { engine: 'sqlite', callers: 2 },
      steps: [{ action: 'elapse', args: [10] }],
    });
    expect(await run('--fault', 'duplicateDeposit', '--require-fired')).toBe(0);
    expect(JSON.parse(printed[0] ?? '')).toMatchObject({
      complete: true,
      candidates: 48,
      fired: 48,
      unconfirmed: 0,
    });
    expect(await run('--fault', 'sendAgain', '--require-fired')).toBe(2);
    expect(JSON.parse(printed[1] ?? '')).toMatchObject({
      complete: false,
      candidates: 0,
      unconfirmed: 0,
      fired: 0,
    });
  });
}, 30_000);

test.each(['--races', '--deadlines'])(
  'strict sweeps require a confirmed branch for %s',
  async (mode) => {
    await withScratchFolder(async (folder) => {
      const path = folder + '/reconcile.json';
      writeJsonFile(path, {
        target: 'storage/reconcile',
        seed: 1,
        fidelity: 'in-process',
        input: { engine: 'sqlite', mutations: [] },
        steps: [{ action: 'reconcile', args: [0, { kind: 'none' }] }],
      });
      const { surroundings, printed } = recordedSurroundings(null);
      const status = await sweepCommand(
        [
          '--replay',
          path,
          '--fault',
          'loseReconcileCommitAnswer',
          mode,
          '--require-fired',
        ],
        surroundings
      );
      expect(status).toBe(2);
      expect(JSON.parse(printed[0] ?? '')).toMatchObject({
        complete: true,
        fired: 1,
        raced: 0,
        timed: 0,
        failures: [],
      });
    });
  },
  30_000
);

test('a strict room sweep keeps the injection through pairs, races and deadlines', async () => {
  await withScratchFolder(async (folder) => {
    const path = folder + '/room.json';
    const play = (clientId: string) => ({
      action: 'domain',
      args: [
        { clientId, payload: { type: 'game-room-cmd/take-one', payload: {} } },
      ],
    });
    writeJsonFile(path, {
      target: 'services/room',
      seed: 42,
      fidelity: 'in-process',
      input: { clientCount: 2, mildFaults: false },
      steps: [{ action: 'together', args: [[play('c0'), play('c1')]] }],
      decisions: { schedule: { rest: 'first', picks: [] } },
    });
    const { surroundings, printed } = recordedSurroundings(null);
    const status = await sweepCommand(
      [
        '--replay',
        path,
        '--fault',
        'network',
        '--pairs',
        '--races',
        '--deadlines',
        '--require-fired',
      ],
      surroundings
    );
    expect(status).toBe(0);
    const report = timedSweepResult.parse(JSON.parse(printed[0] ?? ''));
    expect(report).toMatchObject({
      complete: true,
      skipped: 0,
      unconfirmed: 0,
      failures: [],
    });
    expect(report.confirmedDeadlines).toBeGreaterThan(0);
    expect(report.confirmedDeadlines).toBe(report.timed);
    expect(report.confirmedRaces).toBeGreaterThan(0);
    expect(report.confirmedPairs).toBeGreaterThan(0);
    expect(report.confirmedRaces).toBe(report.raced);
    expect(report.confirmedPairs).toBe(report.paired);
    expect(report.fired).toBe(report.candidates);
    expect(report.recovered).toBe(report.fired);
  });
}, 30_000);
