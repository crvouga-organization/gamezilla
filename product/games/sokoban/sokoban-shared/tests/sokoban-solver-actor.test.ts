import { expect, test } from 'bun:test';
import {
  actorEntry,
  installActorHost,
  openActor,
} from '@platform/actor-shared/actor';
import { localPorts } from '@platform/actor-shared/actor-protocol';
import {
  requestSokobanCrateRoute,
  requestSokobanSolvability,
  sokobanSolver,
} from '../src/sokoban-game';
import { initialSokobanPosition } from '../src/sokoban-position';
import { boardFromRows } from '../src/sokoban-rows';
import type { SokobanBoard, SokobanDirection } from '../src/sokoban-types';

function mustBoard(rows: readonly string[]): SokobanBoard {
  const parsed = boardFromRows(rows);
  if (!parsed.valid) throw new Error('invalid test board');
  return parsed.value;
}

const SIMPLE_BOARD = mustBoard(['######', '#@$. #', '######']);
const BLOCKED_BOARD = mustBoard(['#####', '#@$ #', '#  .#', '#####']);

test('sokobanSolver validates request and result shapes', () => {
  const start = initialSokobanPosition(SIMPLE_BOARD);
  if (!start.valid) throw new Error('invalid start');
  expect(sokobanSolver.input(null)).toBe(false);
  expect(sokobanSolver.input({ kind: 'unknown' })).toBe(false);
  expect(
    sokobanSolver.input({
      kind: 'solvability',
      board: SIMPLE_BOARD,
      maxExpansions: 100,
    })
  ).toBe(true);
  expect(
    sokobanSolver.input({
      kind: 'crate-route',
      board: SIMPLE_BOARD,
      position: start.value,
      target: 10,
      from: 8,
      maxExpansions: 100,
    })
  ).toBe(true);
  expect(sokobanSolver.output?.(null)).toBe(false);
  expect(sokobanSolver.output?.({ kind: 'unknown' })).toBe(false);
  expect(
    sokobanSolver.output?.({
      kind: 'solvability',
      result: { status: 'inconclusive' },
    })
  ).toBe(true);
  expect(
    sokobanSolver.output?.({ kind: 'crate-route', moves: ['right'] })
  ).toBe(true);
});

test('requestSokobanSolvability and requestSokobanCrateRoute run synchronously without a remote host', () => {
  let solvability: unknown = null;
  const cancelSolv = requestSokobanSolvability(SIMPLE_BOARD, 2_000, (res) => {
    solvability = res;
  });
  cancelSolv();
  expect(solvability).toMatchObject({ status: 'solvable' });

  const start = initialSokobanPosition(SIMPLE_BOARD);
  if (!start.valid) throw new Error('invalid start');
  let moves: readonly SokobanDirection[] = [];
  const cancelRoute = requestSokobanCrateRoute(
    {
      board: SIMPLE_BOARD,
      position: start.value,
      target: 10,
      from: 8,
      maxExpansions: 200,
    },
    (res) => {
      moves = res;
    }
  );
  cancelRoute();
  expect(moves).toEqual(['right', 'right']);

  let blockedTarget: readonly SokobanDirection[] = ['up'];
  requestSokobanCrateRoute(
    {
      board: SIMPLE_BOARD,
      position: start.value,
      target: 0,
      from: 8,
      maxExpansions: 200,
    },
    (res) => {
      blockedTarget = res;
    }
  );
  expect(blockedTarget).toEqual([]);

  const blockedStart = initialSokobanPosition(BLOCKED_BOARD);
  if (!blockedStart.valid) throw new Error('invalid blocked start');
  let unsolvableMoves: readonly SokobanDirection[] = ['up'];
  requestSokobanCrateRoute(
    {
      board: BLOCKED_BOARD,
      position: blockedStart.value,
      target: 13,
      from: 7,
      maxExpansions: 200,
    },
    (res) => {
      unsolvableMoves = res;
    }
  );
  expect(unsolvableMoves).toEqual([]);
});

test('requestSokobanSolvability and requestSokobanCrateRoute use a remote actor host and cancel cleanly', async () => {
  const remove = installActorHost((name) => {
    if (name !== 'sokoban-solver') return null;
    const [caller, worker] = localPorts();
    actorEntry(sokobanSolver)(worker);
    return caller;
  });
  try {
    const solvability = await new Promise<unknown>((resolve) => {
      requestSokobanSolvability(SIMPLE_BOARD, 2_000, resolve);
    });
    expect(solvability).toMatchObject({ status: 'solvable' });

    const start = initialSokobanPosition(SIMPLE_BOARD);
    if (!start.valid) throw new Error('invalid start');
    const moves = await new Promise<readonly SokobanDirection[]>((resolve) => {
      requestSokobanCrateRoute(
        {
          board: SIMPLE_BOARD,
          position: start.value,
          target: 10,
          from: 8,
          maxExpansions: 200,
        },
        resolve
      );
    });
    expect(moves).toEqual(['right', 'right']);

    let cancelledCalled = false;
    const cancel = requestSokobanSolvability(SIMPLE_BOARD, 2_000, () => {
      cancelledCalled = true;
    });
    cancel();
    await Promise.resolve();
    expect(cancelledCalled).toBe(false);

    const direct = openActor(sokobanSolver);
    expect(direct.remote).toBe(true);
    direct.stop();
  } finally {
    remove();
  }
});

test('requestSokobanSolvability and requestSokobanCrateRoute handle worker and host failures', async () => {
  const removeBroken = installActorHost(() => ({
    post() {
      throw new Error('broken post');
    },
    listen(_receive, fail) {
      queueMicrotask(() => fail(new Error('worker failed')));
    },
    close() {
      return undefined;
    },
  }));
  try {
    const failedSolv = await new Promise<unknown>((resolve) => {
      requestSokobanSolvability(SIMPLE_BOARD, 2_000, resolve);
    });
    expect(failedSolv).toBeNull();

    const start = initialSokobanPosition(SIMPLE_BOARD);
    if (!start.valid) throw new Error('invalid start');
    const failedRoute = await new Promise<readonly SokobanDirection[]>(
      (resolve) => {
        requestSokobanCrateRoute(
          {
            board: SIMPLE_BOARD,
            position: start.value,
            target: 10,
            from: 8,
            maxExpansions: 200,
          },
          resolve
        );
      }
    );
    expect(failedRoute).toEqual([]);
  } finally {
    removeBroken();
  }

  const removeThrow = installActorHost(() => {
    throw new Error('host threw');
  });
  try {
    let failed: unknown = 'unset';
    requestSokobanSolvability(SIMPLE_BOARD, 2_000, (res) => {
      failed = res;
    });
    expect(failed).toBeNull();
  } finally {
    removeThrow();
  }
});
