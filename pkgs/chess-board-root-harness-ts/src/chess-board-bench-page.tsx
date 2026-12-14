import { ChessSample } from '@pkgs/chess-board-root-client-ts/testing';
import {
  BOARD_PERF_BUDGETS,
  generatePlyFens,
  measureSync,
} from '@pkgs/chess-board-root-client-ts/testing/evidence';
import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import type { Clock, Timers } from '@pkgs/clock-shared-ts/types';
import { Experiment } from '@pkgs/ui-semantic-client-ts/semantic-session';

import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

export type BenchResultLine = {
  readonly label: string;
  readonly detail: string;
};

type PushLine = (label: string, detail: string) => void;

function formatMs(n: number): string {
  return `${n.toFixed(2)}ms`;
}

function nextTask(timers: Timers): Promise<void> {
  return new Promise<void>((resolve) => {
    timers.setTimeout(() => resolve(), 0);
  });
}

async function scrubPlies(
  clock: Clock,
  timers: Timers,
  setFen: (fen: string | undefined) => void,
  pushLine: PushLine
): Promise<void> {
  const fens = generatePlyFens(200);
  const t0 = clock.now();
  for (const fen of fens) {
    setFen(fen);
    await nextTask(timers);
  }
  pushLine(
    'Scrub 200 plies',
    `${fens.length} FENs in ${formatMs(clock.now() - t0)} (long-task budget ${BOARD_PERF_BUDGETS.longTaskMs}ms)`
  );
}

function mountTwenty(
  clock: Clock,
  setBoardCount: (n: number) => void,
  pushLine: PushLine
): void {
  const measure = measureSync(
    () => {
      setBoardCount(20);
    },
    1,
    clock.now
  );
  pushLine(
    'Mount 20 boards',
    `setState ${formatMs(measure.totalMs)} (mount budget ${BOARD_PERF_BUDGETS.mountScriptingMs}ms)`
  );
}

export function ChessBoardBenchPage(): JSX.Element {
  const clock = useClock();
  const timers = useTimers();
  const [fen, setFen] = createSignal<string | undefined>(undefined);
  const [boardCount, setBoardCount] = createSignal(1);
  const [lines, setLines] = createSignal<readonly BenchResultLine[]>([]);
  const pushLine: PushLine = (label, detail) => {
    setLines((prev) => [...prev, { label, detail }]);
  };

  return (
    <Experiment
      trials={[
        {
          label: 'Scrub 200 plies',
          run: () => {
            void scrubPlies(clock, timers, setFen, pushLine);
          },
        },
        {
          label: 'Mount 20 boards',
          run: () => mountTwenty(clock, setBoardCount, pushLine),
        },
      ]}
      reset={{
        label: 'Reset',
        run: () => {
          setBoardCount(1);
          setFen(undefined);
          setLines([]);
        },
      }}
      constraints={
        <>
          Budgets: mount {BOARD_PERF_BUDGETS.mountScriptingMs}ms, INP{' '}
          {BOARD_PERF_BUDGETS.inpMs}ms, long task{' '}
          {BOARD_PERF_BUDGETS.longTaskMs}ms.
        </>
      }
      copies={boardCount()}
      sample={() => <ChessSample fen={fen()} />}
      results={lines()}
    />
  );
}
