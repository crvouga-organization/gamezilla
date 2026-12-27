import { expect, test } from 'bun:test';
import { writeJsonFile } from '@product/exploratory-testing-harness/json-files';
import { withScratchFolder } from '@product/scenario-player-harness/scratch-folder';
import { sweepCommand } from '../src/replay-command';
import { recordedSurroundings } from './surroundings';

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
      await run('--fault', 'loseReconcileCommitAnswer', '--require-fired')
    ).toBe(0);
    expect(JSON.parse(printed[1] ?? '')).toMatchObject({
      complete: true,
      skipped: 0,
      unconfirmed: 0,
      failures: [],
    });
    expect(await run('--fault', 'absent')).toBe(2);
    expect(JSON.parse(printed[2] ?? '')).toMatchObject({
      candidates: 0,
      complete: false,
    });
    writeJsonFile(path, {
      target: 'storage/transactions',
      seed: 1,
      fidelity: 'in-process',
      input: { engine: 'sqlite', callers: 2 },
      steps: [{ action: 'elapse', args: [10] }],
    });
    expect(await run('--fault', 'duplicateDeposit', '--require-fired')).toBe(0);
    expect(JSON.parse(printed[3] ?? '')).toMatchObject({
      complete: true,
      candidates: 48,
      fired: 48,
      unconfirmed: 0,
    });
    expect(await run('--fault', 'sendAgain', '--require-fired')).toBe(2);
    expect(JSON.parse(printed[4] ?? '')).toMatchObject({
      complete: false,
      candidates: 0,
      unconfirmed: 0,
      fired: 0,
    });
  });
}, 30_000);

test('strict sweeps cannot pass a requested race with no contested choices', async () => {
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
        '--races',
        '--require-fired',
      ],
      surroundings
    );
    expect(status).toBe(2);
    expect(JSON.parse(printed[0] ?? '')).toMatchObject({
      complete: true,
      fired: 1,
      raced: 0,
      failures: [],
    });
  });
}, 30_000);

test('two simultaneous room commands exercise both requested modes in a strict sweep', async () => {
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
        '--require-fired',
      ],
      surroundings
    );
    expect(status).toBe(0);
    const report = JSON.parse(printed[0] ?? '');
    expect(report).toMatchObject({
      complete: true,
      skipped: 0,
      unconfirmed: 0,
      failures: [],
    });
    expect(report.confirmedRaces).toBeGreaterThan(0);
    expect(report.confirmedPairs).toBeGreaterThan(0);
    expect(report.confirmedRaces).toBe(report.raced);
    expect(report.confirmedPairs).toBe(report.paired);
    expect(report.fired).toBe(report.candidates);
  });
}, 30_000);
