import { expect, mock, test } from 'bun:test';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import {
  type AnimationFramePort,
  afterFirstRender,
  renderApplication,
} from '@platform/ui-client/render-application';

function heldFrames(): AnimationFramePort & { paint: () => void } {
  const waiting: ((timestampMs: number) => void)[] = [];
  return {
    request: (callback) => waiting.push(callback),
    paint: () => {
      for (const callback of waiting.splice(0)) callback(0);
    },
  };
}

async function drain(): Promise<void> {
  for (let turn = 0; turn < 8; turn += 1) await Promise.resolve();
}

test('rendering without browser tool support does not load the agent', () => {
  const defer = mock(
    (load: () => Promise<typeof import('@ui-sdk/solid/agent')>) => ({ load })
  );
  const dispose = renderApplication(
    () => 'ready',
    document.createElement('div'),
    defer
  );
  try {
    expect(defer).not.toHaveBeenCalled();
  } finally {
    dispose();
  }
});

test('browser tools only register while the application is mounted', async () => {
  const registerTool = mock(
    (_tool: unknown, options: { signal: AbortSignal }) =>
      Promise.resolve(options.signal)
  );
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    value: { registerTool },
  });
  try {
    const agent = import('@ui-sdk/solid/agent');
    const defer = mock(() => ({ load: () => agent }));
    const host = document.createElement('div');
    renderApplication(() => 'ready', host, defer)();
    await agent;
    expect(registerTool).not.toHaveBeenCalled();

    const dispose = renderApplication(() => 'ready', host, defer);
    try {
      await agent;
      expect(defer).toHaveBeenCalledTimes(2);
      expect(registerTool).toHaveBeenCalled();
      expect(registerTool.mock.calls[0]?.[1].signal.aborted).toBe(false);
    } finally {
      dispose();
    }
    expect(registerTool.mock.calls[0]?.[1].signal.aborted).toBe(true);
  } finally {
    Reflect.deleteProperty(document, 'modelContext');
  }
});

test('afterFirstRender resolves in the task after the next frame', async () => {
  const time = createHarnessClock();
  const frames = heldFrames();
  let resolved = false;
  void afterFirstRender(time.timers, frames).then(() => {
    resolved = true;
  });
  frames.paint();
  await drain();
  expect(resolved).toBe(false);
  time.clock.advance(0);
  await drain();
  expect(resolved).toBe(true);
});

test('afterFirstRender falls back to a timer when no frame is painted', async () => {
  const time = createHarnessClock();
  let resolved = false;
  void afterFirstRender(time.timers, heldFrames()).then(() => {
    resolved = true;
  });
  time.clock.advance(49);
  await drain();
  expect(resolved).toBe(false);
  time.clock.advance(1);
  await drain();
  expect(resolved).toBe(true);
});

test('afterFirstRender invokes beforePostPaint before resolving on painted frames, never on the fallback timer', async () => {
  const time = createHarnessClock();
  const order: string[] = [];
  const frames = {
    ...heldFrames(),
    beforePostPaint: () => order.push('beforePostPaint'),
  };
  void afterFirstRender(time.timers, frames).then(() => {
    order.push('resolved');
  });
  frames.paint();
  time.clock.advance(0);
  await drain();
  expect(order).toEqual(['beforePostPaint', 'resolved']);

  const fallbackOrder: string[] = [];
  const hiddenFrames = {
    ...heldFrames(),
    beforePostPaint: () => fallbackOrder.push('beforePostPaint'),
  };
  void afterFirstRender(time.timers, hiddenFrames).then(() => {
    fallbackOrder.push('resolved');
  });
  time.clock.advance(50);
  await drain();
  expect(fallbackOrder).toEqual(['resolved']);
});
