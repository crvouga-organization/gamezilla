import { expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  executionDigest,
  type ScenarioOutcome,
} from '@platform/deterministic-scenario-shared/outcome';
import {
  readReplay,
  replayScenario,
  scenarioReplay,
} from '@platform/deterministic-scenario-shared/replay';
import { scriptLifecycle } from '@platform/deterministic-scenario-shared/script-lifecycle';
import { ScenarioError } from '@platform/deterministic-scenario-shared/system-script';
import { systemTarget } from '@platform/deterministic-scenario-shared/system-target';
import { runFeature } from '@platform/gherkin-server/bun-test';
import { setWorld } from '@platform/gherkin-shared/registry';
import type { BoardScript } from '@product/chess-board-harness/board-world';
import {
  CHESS_BOARD,
  CHESS_BOARD_TARGET,
  openBoard,
} from '@product/chess-board-harness/chess-board';
import './steps/index';

const FEATURE = 'product/games/chess/specs/board-motion.feature';
const CAPTURE = 'A capture settles on the destination';
const cases = new Map<string, () => Promise<void>>();
runFeature(
  await Bun.file(new URL(`../../../../../${FEATURE}`, import.meta.url)).text(),
  {
    packageName: '@product/chess-board-harness',
    featureUri: FEATURE,
    tags: '',
  },
  (name, run) => cases.set(name, run)
);

async function capture(target = CHESS_BOARD_TARGET): Promise<ScenarioOutcome> {
  const worlds: BoardScript[] = [];
  setWorld<BoardScript>(
    scriptLifecycle(async () => {
      const board = await openBoard(target);
      worlds.push(board);
      return board;
    })
  );
  try {
    await present(cases.get(CAPTURE), CAPTURE)();
    return await present(worlds[0], 'the capture scenario').finish();
  } catch (error) {
    if (error instanceof ScenarioError) return error.outcome;
    throw error;
  } finally {
    setWorld<BoardScript>(scriptLifecycle(() => openBoard()));
  }
}

test('the feature and the catalog replay the same capture, animation time and render checks', async () => {
  const played = await capture();
  expect(played.failure).toBeNull();
  expect(played.scenario.steps.map(({ action }) => action)).toEqual([
    'setupBoard',
    'movePiece',
    'elapse',
  ]);
  expect(played.virtualMs).toBe(1000);
  expect(played.checks['chess-board.paint']).toBe(3);
  const { scenario } = readReplay(
    JSON.parse(JSON.stringify(scenarioReplay(played.scenario, null)))
  );
  const replayed = await replayScenario(CHESS_BOARD_TARGET, scenario, null);
  expect(executionDigest(replayed)).toBe(executionDigest(played));
  expect(replayed.checks).toEqual(played.checks);
}, 15_000);

test('a new settled invariant fails the same feature and its replay after the Then assertions', async () => {
  const target = systemTarget({
    ...CHESS_BOARD,
    invariants: [
      ...CHESS_BOARD.invariants,
      {
        id: 'test.capture',
        contract: 'A planted rejection of the captured position.',
        domain: 'ui',
        guarantee: 'safety',
        scope: 'the chessboard',
        timing: 'settled',
        severity: 'high',
        trust: 'proven',
        needs: [],
        basis: FEATURE,
        evidence: 'the last move',
        check: ({ surface }) => {
          if (surface.app.probe().lastMove?.to === 'd5')
            throw new Error('planted rejection');
        },
      },
    ],
  });
  const failed = await capture(target);
  expect(failed.failure).toMatchObject({
    phase: 'settle',
    invariant: 'test.capture',
  });
  expect(failed.timeline).toHaveLength(3);
  const replayed = await replayScenario(target, failed.scenario, null);
  expect(replayed.failure?.fingerprint).toBe(failed.failure?.fingerprint);
});
