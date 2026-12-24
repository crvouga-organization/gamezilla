import { afterEach, expect, test } from 'bun:test';
import { ClockProvider, type FramePort } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { PairedPanels } from '@pkgs/ui-root-client-ts/paired-panels';
import { ThemeProvider } from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, render } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function createManualPaintClock(): {
  harness: ReturnType<typeof createHarnessClock>;
  frame: FramePort;
  beforePostPaintCalls: () => number;
  paintNext: () => void;
} {
  const harness = createHarnessClock();
  const callbacks = new Map<number, (at: number) => void>();
  let nextId = 0;
  let beforePostPaint = 0;
  const frame: FramePort = {
    synchronizedWithPaint: true,
    request: (cb) => {
      nextId += 1;
      callbacks.set(nextId, cb);
      return nextId;
    },
    cancel: (id) => {
      callbacks.delete(id);
    },
    beforePostPaint: () => {
      beforePostPaint += 1;
    },
  };
  return {
    harness,
    frame,
    beforePostPaintCalls: () => beforePostPaint,
    paintNext: () => {
      const queued = [...callbacks.values()];
      callbacks.clear();
      for (const cb of queued) cb(0);
      harness.clock.advance(0);
      flush();
    },
  };
}

test('PairedPanels defers mounting the hidden panel until afterPaint on compact viewports and keeps it mounted across switches', () => {
  const { harness, frame, beforePostPaintCalls, paintNext } =
    createManualPaintClock();
  const [selected, setSelected] = createSignal<'own' | 'target'>('target');
  let ownMounts = 0;
  let targetMounts = 0;

  function OwnPanel() {
    ownMounts += 1;
    return <div data-testid="own-board">Own</div>;
  }
  function TargetPanel() {
    targetMounts += 1;
    return <div data-testid="target-board">Target</div>;
  }

  render(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={frame}>
      <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
        <PairedPanels
          label="Boards"
          testId="battle"
          keys={['own', 'target']}
          labels={{ own: 'Own', target: 'Target' }}
          selected={selected()}
          onSelect={setSelected}
          sideBySide="wide"
          first={<OwnPanel />}
          second={<TargetPanel />}
        />
      </ThemeProvider>
    </ClockProvider>
  ));

  expect(targetMounts).toBe(1);
  expect(ownMounts).toBe(0);

  paintNext();
  expect(beforePostPaintCalls()).toBe(1);
  expect(ownMounts).toBe(1);

  setSelected('own');
  flush();
  setSelected('target');
  flush();
  expect(ownMounts).toBe(1);
  expect(targetMounts).toBe(1);
});

test('PairedPanels mounts both panels immediately on wide desktop viewports', () => {
  const { harness, frame } = createManualPaintClock();
  let ownMounts = 0;
  let targetMounts = 0;

  function OwnPanel() {
    ownMounts += 1;
    return <div>Own</div>;
  }
  function TargetPanel() {
    targetMounts += 1;
    return <div>Target</div>;
  }

  render(() => (
    <ClockProvider clock={harness.clock} timers={harness.timers} frame={frame}>
      <ThemeProvider fixedLayout={{ width: 1280, height: 800 }}>
        <PairedPanels
          label="Boards"
          testId="battle"
          keys={['own', 'target']}
          labels={{ own: 'Own', target: 'Target' }}
          selected="target"
          onSelect={() => undefined}
          sideBySide="wide"
          first={<OwnPanel />}
          second={<TargetPanel />}
        />
      </ThemeProvider>
    </ClockProvider>
  ));

  expect(ownMounts).toBe(1);
  expect(targetMounts).toBe(1);
});
