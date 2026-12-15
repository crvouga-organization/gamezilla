import { expect, test } from 'bun:test';
import { createFitObserver } from '@pkgs/ui-root-client-ts/observe-element-resize';

function manualFrames() {
  const frames = new Map<number, FrameRequestCallback>();
  let serial = 0;
  const view = {
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.set(++serial, callback);
      return serial;
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id);
    },
  };
  const runFrames = () => {
    for (const [id, callback] of [...frames]) {
      frames.delete(id);
      callback(0);
    }
  };
  return { view, runFrames };
}

function fittedPanels(names: readonly string[]) {
  const { view, runFrames } = manualFrames();
  const reads: string[] = [];
  const panels = names.map((name) => {
    const panel = document.createElement('div');
    document.body.append(panel);
    const observer = createFitObserver(view, () => {
      reads.push(`${name}:${panel.dataset['step'] ?? ''}`);
      return 1;
    });
    observer?.observe(panel);
    return { panel, observer };
  });
  runFrames();
  reads.length = 0;
  const change = async (step: string) => {
    for (const { panel } of panels) panel.dataset['step'] = step;
    await Promise.resolve();
  };
  const remove = () => {
    for (const { panel, observer } of panels) {
      observer?.disconnect();
      panel.remove();
    }
  };
  return { reads, change, remove, runFrames };
}

// regression: fit-settled-on-every-change-delayed-taps
test('changes made before a paint settle every fit once, at that paint', async () => {
  const fitted = fittedPanels(['board', 'rail']);
  try {
    await fitted.change('pressed');
    await fitted.change('released');
    await fitted.change('dropped');
    expect(fitted.reads).toEqual([]);
    fitted.runFrames();
    expect(fitted.reads).toEqual([
      'board:dropped',
      'rail:dropped',
      'board:dropped',
      'rail:dropped',
    ]);
  } finally {
    fitted.remove();
  }
});

test('leaving every fit before the paint cancels its settle', async () => {
  const fitted = fittedPanels(['board']);
  await fitted.change('pressed');
  fitted.remove();
  fitted.runFrames();
  expect(fitted.reads).toEqual([]);
});
