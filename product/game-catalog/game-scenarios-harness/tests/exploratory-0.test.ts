import { expect, test } from 'bun:test';
import { exploreFaults } from '@platform/deterministic-scenario-shared/fault-exploration';
import { replayScenario } from '@platform/deterministic-scenario-shared/replay';
import { exploratorySuite } from '@platform/exploratory-testing-shared/exploratory-suite';
import { exploreDeadlines } from '@platform/exploratory-testing-shared/schedule-exploration';
import { CHESS_BOARD_TARGET } from '@product/chess-board-harness/chess-board';
import { GAME_TARGETS } from '../src/targets';

exploratorySuite(
  GAME_TARGETS.filter((_, index) => index % 3 === 0),
  { seed: 'pull-request', batches: 10, scenariosPerBatch: 10 }
);

test('every table endpoint can restart before and after a move, and the accepted move can be redelivered', async () => {
  const target = GAME_TARGETS.find((t) => t.id === 'games/connect-four/table');
  if (!target) throw new Error('missing Connect Four table');
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 5,
      network: null,
      decisions: null,
      input: null,
      steps: [{ action: 'move', args: [0] }],
    },
    null
  );
  expect(base.failure).toBeNull();
  const report = await exploreFaults({
    target,
    base,
    maxReplays: 25,
    limits: null,
    expired: () => false,
  });
  expect(report.failures.map((o) => o.failure)).toEqual([]);
  expect(report.byFault['restart']).toMatchObject({ candidates: 8, fired: 8 });
  expect(report.byPhase).toContainEqual(
    expect.objectContaining({ action: 'retryMove', phase: 'retry', fired: 1 })
  );
  expect(report.byFault['retryMove']).toMatchObject({
    candidates: 1,
    fired: 1,
  });
});

test('the chessboard offers only outstanding moves and cancelled completions', async () => {
  const refusal = { action: 'refuseOfferedMove', args: [] };
  const result = await replayScenario(
    CHESS_BOARD_TARGET,
    {
      target: CHESS_BOARD_TARGET.id,
      fidelity: 'in-process',
      seed: 11,
      input: null,
      network: null,
      decisions: null,
      steps: [
        refusal,
        { action: 'movePiece', args: ['e2', 'e4'] },
        refusal,
        { action: 'finishEarlierAnimation', args: [] },
        { action: 'setupOfferedWhiteMove', args: [] },
        { action: 'confirmOfferedPosition', args: [] },
      ],
    },
    null
  );
  expect(result.failure).toBeNull();
  const sites = result.timeline.map((entry) => entry.sites);
  expect(sites[0]).toEqual({
    refuseOfferedMove: [],
    finishEarlierAnimation: [],
  });
  expect(sites[1]?.['refuseOfferedMove']).toEqual([
    { args: [], placement: 'after' },
  ]);
  expect(sites[2]).toEqual({
    refuseOfferedMove: [{ args: [], fired: true }],
    finishEarlierAnimation: [{ args: [], placement: 'after' }],
  });
  expect(sites[3]?.['finishEarlierAnimation']).toEqual([
    { args: [], fired: true },
  ]);
  expect(sites[4]?.['refuseOfferedMove']).toHaveLength(1);
  expect(sites[5]?.['refuseOfferedMove']).toEqual([]);
});

test('a refusal can arrive before, at or after the board finishes moving', async () => {
  const target = CHESS_BOARD_TARGET;
  const base = await replayScenario(
    target,
    {
      target: target.id,
      fidelity: 'in-process',
      seed: 11,
      input: null,
      network: null,
      decisions: null,
      steps: [
        { action: 'movePiece', args: ['e2', 'e4'] },
        { action: 'refuseOfferedMove', args: [] },
      ],
    },
    null
  );
  expect(base.failure).toBeNull();
  const delays: unknown[] = [];
  const report = await exploreDeadlines({
    target,
    base,
    maxReplays: 3,
    expired: () => false,
    limits: null,
    observe: ({ timeline, features }) => {
      expect(timeline[2]?.action).toBe('refuseOfferedMove');
      expect(features).toContain('fired:refuseOfferedMove');
      delays.push(timeline[1]?.args[0]);
    },
  });
  expect(report).toMatchObject({ reached: 3, failures: [] });
  expect(delays).toEqual([150, 149, 151]);
});
