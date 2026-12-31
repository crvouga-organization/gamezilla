import { expect, test } from 'bun:test';
import {
  cancelFrameBatch,
  createFitObserver,
  scheduleFitSettle,
  scheduleFrameBatch,
} from '@platform/ui-client/observe-element-resize';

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

test('scheduleFitSettle coalesces repeated resizes into one pass and drains self-inflicted style writes', async () => {
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  document.body.append(panel);
  let reads = 0;
  const observer = createFitObserver(view, () => {
    reads++;
    panel.style.setProperty('--game-board-room', `${400 + reads}px`);
    return 400 + reads;
  });
  observer?.observe(panel);
  try {
    runFrames();
    reads = 0;

    scheduleFitSettle(view);
    scheduleFitSettle(view);
    scheduleFitSettle(view);
    expect(reads).toBe(0);

    runFrames();
    expect(reads).toBe(1);

    await Promise.resolve();
    runFrames();
    expect(reads).toBe(1);
  } finally {
    observer?.disconnect();
    panel.remove();
  }
});

function mountMixedFitReaders() {
  const { view, runFrames } = manualFrames();
  const stage = document.createElement('div');
  const content = document.createElement('div');
  document.body.append(stage, content);
  const state = {
    roomReads: 0,
    compositeReads: 0,
    zoomResetPending: false,
    scale: 1,
  };
  const roomObserver = createFitObserver(view, () => {
    state.roomReads += 1;
    return undefined;
  });
  const compositeObserver = createFitObserver(view, () => {
    state.compositeReads += 1;
    if (state.zoomResetPending) {
      state.zoomResetPending = false;
      state.scale = 0.85;
      return undefined;
    }
    return state.scale;
  });
  roomObserver?.observe(stage);
  compositeObserver?.observe(content, { mutations: false });
  return {
    view,
    runFrames,
    state,
    resetCounts: () => {
      state.roomReads = 0;
      state.compositeReads = 0;
    },
    dispose: () => {
      roomObserver?.disconnect();
      compositeObserver?.disconnect();
      stage.remove();
      content.remove();
    },
  };
}

test('scheduleFitSettle stays single-pass when a sibling fit remains stably undefined, but still settles zoom resets', () => {
  const harness = mountMixedFitReaders();
  try {
    scheduleFitSettle(harness.view);
    harness.runFrames();
    harness.resetCounts();

    scheduleFitSettle(harness.view);
    harness.runFrames();
    expect(harness.state.roomReads).toBe(1);
    expect(harness.state.compositeReads).toBe(1);

    scheduleFitSettle(harness.view);
    harness.runFrames();
    expect(harness.state.roomReads).toBe(2);
    expect(harness.state.compositeReads).toBe(2);

    harness.resetCounts();
    harness.state.zoomResetPending = true;
    scheduleFitSettle(harness.view);
    harness.runFrames();
    expect(harness.state.compositeReads).toBeGreaterThan(1);
    expect(harness.state.scale).toBe(0.85);
  } finally {
    harness.dispose();
  }
});

test('createFitObserver runs deferred readers after primary readers and ignores non-layout attribute updates', async () => {
  const { view, runFrames } = manualFrames();
  const stage = document.createElement('div');
  const pill = document.createElement('div');
  stage.append(pill);
  document.body.append(stage);
  const order: string[] = [];
  const deferred = createFitObserver(
    view,
    () => {
      order.push('composite');
      return 1;
    },
    { after: true }
  );
  const primary = createFitObserver(view, () => {
    order.push('room');
    return 400;
  });
  deferred?.observe(stage, { mutations: false });
  primary?.observe(stage);
  try {
    scheduleFitSettle(view);
    runFrames();
    expect(order).toEqual(['room', 'composite']);

    order.length = 0;
    pill.setAttribute('data-tight', '');
    pill.setAttribute('tabindex', '0');
    await Promise.resolve();
    runFrames();
    expect(order).toEqual([]);
  } finally {
    primary?.disconnect();
    deferred?.disconnect();
    stage.remove();
  }
});

test('scheduleFrameBatch drains read tasks before write tasks and fit settles, and runs write tasks queued during read in the same frame', () => {
  const { view, runFrames } = manualFrames();
  const stage = document.createElement('div');
  document.body.append(stage);
  const order: string[] = [];
  const fit = createFitObserver(view, () => {
    order.push('fit-settle');
    return 400;
  });
  fit?.observe(stage, { mutations: false });
  const cancelledWrite = () => {
    order.push('cancelled-write');
  };
  try {
    scheduleFitSettle(view);
    scheduleFrameBatch(view, cancelledWrite, 'write');
    scheduleFrameBatch(
      view,
      () => {
        order.push('read-1');
        cancelFrameBatch(view, cancelledWrite);
        scheduleFrameBatch(view, () => order.push('same-frame-write'), 'write');
      },
      'read'
    );
    scheduleFrameBatch(view, () => order.push('read-2'), 'read');

    runFrames();
    expect(order).toEqual([
      'read-1',
      'read-2',
      'fit-settle',
      'same-frame-write',
    ]);
  } finally {
    fit?.disconnect();
    stage.remove();
  }
});

test('scheduleFitSettle defers after readers to the next frame when a primary reader changes, and runs them same-frame when primary is unchanged', () => {
  const { view, runFrames } = manualFrames();
  const stage = document.createElement('div');
  document.body.append(stage);
  const order: string[] = [];
  let room = 400;
  const primary = createFitObserver(view, () => {
    order.push(`room:${room}`);
    return room;
  });
  const deferred = createFitObserver(
    view,
    () => {
      order.push('composite');
      return 1;
    },
    { after: true }
  );
  primary?.observe(stage, { mutations: false });
  deferred?.observe(stage, { mutations: false });
  try {
    scheduleFitSettle(view);
    runFrames();
    expect(order).toEqual(['room:400', 'composite']);

    order.length = 0;
    scheduleFitSettle(view);
    runFrames();
    expect(order).toEqual(['room:400', 'composite']);

    order.length = 0;
    room = 360;
    scheduleFitSettle(view);
    runFrames();
    expect(order).toEqual(['room:360']);

    runFrames();
    expect(order).toEqual(['room:360', 'composite']);
  } finally {
    primary?.disconnect();
    deferred?.disconnect();
    stage.remove();
  }
});

test('a layout mutation during resize keeps composite measurement off the room write frame', async () => {
  const { view, runFrames } = manualFrames();
  const stage = document.createElement('div');
  document.body.append(stage);
  let width = 400;
  const reads: string[] = [];
  const room = createFitObserver(
    view,
    () => {
      reads.push('room');
      stage.style.width = `${width}px`;
      return width;
    },
    { passes: 1 }
  );
  const composite = createFitObserver(
    view,
    () => {
      reads.push('composite');
      return stage.clientWidth;
    },
    { passes: 1, after: true }
  );
  room?.observe(stage);
  composite?.observe(stage, { mutations: false });
  try {
    scheduleFitSettle(view);
    runFrames();
    expect(reads).toEqual(['room', 'composite']);
    reads.length = 0;

    width = 360;
    scheduleFitSettle(view);
    stage.classList.add('narrow');
    await Promise.resolve();
    runFrames();
    expect(reads).toEqual(['room']);
    runFrames();
    expect(reads).toEqual(['room', 'composite']);
  } finally {
    room?.disconnect();
    composite?.disconnect();
    stage.remove();
  }
});
