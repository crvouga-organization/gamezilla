import { expect, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { HarnessFrames } from '@platform/clock-shared/harness-frames';
import { createHarnessFrames } from '@platform/clock-shared/harness-frames';

const FRAME_MS = 1000 / 60;

function display(startMs = 0) {
  const { clock, timers } = createHarnessClock({ startMs });
  const wholeMs = { now: () => Math.floor(clock.now()) };
  const step = (untilMs: number) => {
    const end = clock.now() + untilMs;
    for (let turn = 0; turn < 1_000; turn += 1) {
      const due = clock.nextDueAt();
      if (due === null || due > end) break;
      clock.set(due);
    }
    clock.set(end);
  };
  return { clock, timers, wholeMs, step };
}

function drawAgainAndAgain(frames: HarnessFrames): readonly number[] {
  const shown: number[] = [];
  const animation = { draw: (at: number) => void shown.push(at) };
  const drawOnce = animation.draw;
  animation.draw = (at) => {
    drawOnce(at);
    frames.request(animation.draw);
  };
  frames.request(animation.draw);
  return shown;
}

test('a display shows sixty frames a second, each at its own moment', () => {
  const { clock, timers, step } = display();
  const shown = drawAgainAndAgain(createHarnessFrames({ clock, timers }));
  step(1_000 + FRAME_MS / 2);
  expect(shown).toHaveLength(60);
  shown.forEach((at, index) => {
    expect(at).toBeCloseTo((index + 1) * FRAME_MS, 6);
  });
});

test.each([0, 1_033, 1_050, 86_400_000 - 7])(
  'a clock of whole milliseconds that starts at %p never shows one frame twice',
  (startMs) => {
    // regression: a-simulated-display-drew-one-moment-for-ever
    const { timers, wholeMs, step } = display(startMs);
    const shown = drawAgainAndAgain(
      createHarnessFrames({ clock: wholeMs, timers })
    );
    step(2_000);
    expect(shown.length).toBeGreaterThanOrEqual(118);
    expect(shown.length).toBeLessThanOrEqual(121);
    const gaps = shown.slice(1).map((at, index) => at - (shown[index] ?? at));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(15);
  }
);

test('a faster display shows more frames', () => {
  const { clock, timers, step } = display();
  const shown = drawAgainAndAgain(
    createHarnessFrames({ clock, timers, refreshHz: 120 })
  );
  step(500 + 1);
  expect(shown).toHaveLength(60);
  expect(() => createHarnessFrames({ clock, timers, refreshHz: 0 })).toThrow(
    'bad refresh rate 0'
  );
});

test('a frame that is called off is not drawn, not even by a callback of the same refresh', () => {
  const { clock, timers, step } = display();
  const frames = createHarnessFrames({ clock, timers });
  const drawn: string[] = [];
  frames.request(() => {
    drawn.push('first');
    frames.cancel(second);
  });
  const second = frames.request(() => drawn.push('second'));
  frames.request(() => drawn.push('third'));
  step(FRAME_MS * 2);
  expect(drawn).toEqual(['first', 'third']);
  frames.cancel(frames.request(() => drawn.push('fourth')));
  expect(clock.nextDueAt()).toBeNull();
  step(FRAME_MS * 2);
  expect(drawn).toEqual(['first', 'third']);
});

test('a clock that is set back does not stop the display', () => {
  const { clock, timers, step } = display(1_000_000);
  let offset = 0;
  const device = { now: () => clock.now() + offset };
  const shown = drawAgainAndAgain(
    createHarnessFrames({ clock: device, timers })
  );
  step(200);
  const before = shown.length;
  offset = -500_000;
  step(200);
  expect(shown.length - before).toBeGreaterThanOrEqual(11);
});
