import { expect, test } from 'bun:test';
import {
  createFitObserver,
  settleBeforePaint,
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

function manualResizes() {
  const original = globalThis.ResizeObserver;
  const watching = new Map<ResizeObserver, () => void>();
  const count = { observed: 0, disconnected: 0 };
  class ManualResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(): void {
      count.observed += 1;
      watching.set(this, () => this.callback([], this));
    }
    unobserve(): void {}
    disconnect(): void {
      count.disconnected += 1;
      watching.delete(this);
    }
  }
  globalThis.ResizeObserver = ManualResizeObserver;
  return {
    count,
    deliver: () => {
      for (const report of [...watching.values()]) report();
    },
    restore: () => {
      globalThis.ResizeObserver = original;
    },
  };
}

test('a change inside a fitted element settles the fit before the next paint', async () => {
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  panel.dataset['shown'] = 'false';
  document.body.append(panel);
  const reads: string[] = [];
  const observer = createFitObserver(view, () => {
    reads.push(panel.dataset['shown'] ?? '');
    return reads.length;
  });
  observer?.observe(panel);
  try {
    runFrames();
    reads.length = 0;
    panel.dataset['shown'] = 'true';
    panel.append(document.createElement('span'));
    await Promise.resolve();
    runFrames();
    expect(reads[0]).toBe('true');
    expect(reads.length).toBeGreaterThan(0);
    observer?.disconnect();
    reads.length = 0;
    panel.dataset['shown'] = 'false';
    await Promise.resolve();
    runFrames();
    expect(reads).toEqual([]);
  } finally {
    observer?.disconnect();
    panel.remove();
  }
});

test('interior SVG and sr-only updates do not schedule layout settles, while outer SVG, data-board-fits and HTML changes do', async () => {
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const ball = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  const hidden = document.createElement('p');
  hidden.className = 'sr-only';
  hidden.textContent = 'Ball at center';
  group.append(ball);
  svg.append(group);
  panel.append(svg, hidden);
  document.body.append(panel);
  let reads = 0;
  const observer = createFitObserver(view, () => ++reads);
  observer?.observe(panel);
  try {
    runFrames();
    reads = 0;

    ball.setAttribute('cx', '120');
    group.setAttribute('transform', 'translate(10 20)');
    svg.append(document.createElementNS('http://www.w3.org/2000/svg', 'line'));
    hidden.textContent = 'Ball at 120';
    hidden.setAttribute('aria-live', 'polite');
    await Promise.resolve();
    runFrames();
    expect(reads).toBe(0);

    svg.setAttribute('class', 'wide');
    await Promise.resolve();
    runFrames();
    expect(reads).toBeGreaterThan(0);

    reads = 0;
    ball.setAttribute('data-board-fits', 'itself');
    await Promise.resolve();
    runFrames();
    expect(reads).toBeGreaterThan(0);

    reads = 0;
    hidden.className = 'visible-notice';
    await Promise.resolve();
    runFrames();
    expect(reads).toBeGreaterThan(0);
  } finally {
    observer?.disconnect();
    panel.remove();
  }
});

test('mutationsFilter can suppress non-layout attribute updates on observed containers', async () => {
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  document.body.append(panel);
  let reads = 0;
  const observer = createFitObserver(view, () => ++reads, {
    mutationsFilter: (record) => record.attributeName !== 'data-tick',
  });
  observer?.observe(panel);
  try {
    runFrames();
    reads = 0;
    panel.setAttribute('data-tick', '42');
    await Promise.resolve();
    runFrames();
    expect(reads).toBe(0);

    panel.setAttribute('data-mode', 'compact');
    await Promise.resolve();
    runFrames();
    expect(reads).toBeGreaterThan(0);
  } finally {
    observer?.disconnect();
    panel.remove();
  }
});

test('settleBeforePaint settles a late-registered reader in the same frame before paint', async () => {
  const { view, runFrames } = manualFrames();
  let firstReads = 0;
  let lateReads = 0;
  const stopFirst = settleBeforePaint(
    view,
    () => {
      firstReads += 1;
      return 100;
    },
    { passes: 1 }
  );
  let stopLate: (() => void) | undefined;
  try {
    await Promise.resolve();
    expect(firstReads).toBe(1);

    stopLate = settleBeforePaint(
      view,
      () => {
        lateReads += 1;
        return 175;
      },
      { passes: 1 }
    );
    await Promise.resolve();
    expect(lateReads).toBe(1);
    expect(firstReads).toBe(1);

    runFrames();
    expect(lateReads).toBe(1);
    expect(firstReads).toBe(1);
  } finally {
    stopFirst();
    stopLate?.();
  }
});

test('settleBeforePaint stops once remaining readers match their prior pass instead of running an extra pass when a single-pass reader finishes', async () => {
  const { view, runFrames } = manualFrames();
  let singleReads = 0;
  let multiReads = 0;
  const stopSingle = settleBeforePaint(
    view,
    () => {
      singleReads += 1;
      return 249;
    },
    { passes: 1 }
  );
  const stopMulti = settleBeforePaint(view, () => {
    multiReads += 1;
    return 1;
  });
  try {
    await Promise.resolve();
    expect(singleReads).toBe(1);
    expect(multiReads).toBe(2);
    runFrames();
    expect(multiReads).toBe(2);
  } finally {
    stopSingle();
    stopMulti();
  }
});

test('settleBeforePaint settles primary readers before deferred after readers even when deferred registers first', async () => {
  const { view, runFrames } = manualFrames();
  const order: string[] = [];
  let fitted = false;
  const stopDeferred = settleBeforePaint(
    view,
    () => {
      order.push(fitted ? 'after:fitted' : 'after:unfitted');
      return fitted ? 1 : 0.75;
    },
    { after: true }
  );
  const stopPrimary = settleBeforePaint(view, () => {
    order.push('primary');
    fitted = true;
    return 374;
  });
  try {
    await Promise.resolve();
    expect(order[0]).toBe('primary');
    expect(order).not.toContain('after:unfitted');
    expect(order).toContain('after:fitted');
    runFrames();
  } finally {
    stopDeferred();
    stopPrimary();
  }
});

test('createFitObserver flushes primary readers before deferred after readers on resize settle', async () => {
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  document.body.append(panel);
  const order: string[] = [];
  let fitted = false;
  const deferredObserver = createFitObserver(
    view,
    () => {
      order.push(fitted ? 'after:fitted' : 'after:unfitted');
      return fitted ? 1 : 0.75;
    },
    { after: true }
  );
  const primaryObserver = createFitObserver(view, () => {
    order.push('primary');
    fitted = true;
    return 374;
  });
  deferredObserver?.observe(panel);
  primaryObserver?.observe(panel);
  try {
    panel.dataset['changed'] = '1';
    await Promise.resolve();
    runFrames();
    expect(order[0]).toBe('primary');
    expect(order).not.toContain('after:unfitted');
    expect(order).toContain('after:fitted');
  } finally {
    deferredObserver?.disconnect();
    primaryObserver?.disconnect();
    panel.remove();
  }
});

test('settleBeforePaint syncs settled readers into createFitObserver so initial ResizeObserver and self-writes do not re-settle', async () => {
  const resizes = manualResizes();
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  document.body.append(panel);
  let reads = 0;
  const read = () => {
    reads += 1;
    panel.style.setProperty('--whole-board-fit', '330px');
    return 330;
  };
  const observer = createFitObserver(view, read);
  observer?.observe(panel);
  const stopSettle = settleBeforePaint(view, read);
  try {
    await Promise.resolve();
    const afterInitialSettle = reads;
    expect(afterInitialSettle).toBeGreaterThan(0);
    expect(resizes.count.disconnected).toBeGreaterThan(0);

    runFrames();
    expect(resizes.count.observed).toBeGreaterThan(1);
    resizes.deliver();
    expect(reads).toBe(afterInitialSettle);

    panel.dataset['changed'] = '1';
    await Promise.resolve();
    runFrames();
    expect(reads).toBeGreaterThan(afterInitialSettle);
  } finally {
    stopSettle();
    observer?.disconnect();
    panel.remove();
    resizes.restore();
  }
});

test('settleBeforePaint animation frame only retries unsettled readers without re-reading already-settled siblings', async () => {
  const { view, runFrames } = manualFrames();
  let settledReads = 0;
  let unsettledReads = 0;
  let ready = false;
  const stopSettled = settleBeforePaint(
    view,
    () => {
      settledReads += 1;
      return 320;
    },
    { passes: 1 }
  );
  const stopUnsettled = settleBeforePaint(
    view,
    () => {
      unsettledReads += 1;
      return ready ? 400 : undefined;
    },
    { passes: 1 }
  );
  try {
    await Promise.resolve();
    expect(settledReads).toBe(1);
    const beforeFrameUnsettled = unsettledReads;
    expect(beforeFrameUnsettled).toBeGreaterThan(0);

    ready = true;
    runFrames();
    expect(settledReads).toBe(1);
    expect(unsettledReads).toBeGreaterThan(beforeFrameUnsettled);
  } finally {
    stopSettled();
    stopUnsettled();
  }
});

test('createFitObserver with passes: 1 runs a single pass per mutation instead of multi-pass settling, while still retrying undefined', async () => {
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  document.body.append(panel);
  let reads = 0;
  let returnUndefinedOnce = false;
  const observer = createFitObserver(
    view,
    () => {
      reads += 1;
      if (returnUndefinedOnce) {
        returnUndefinedOnce = false;
        return undefined;
      }
      return reads;
    },
    { passes: 1 }
  );
  observer?.observe(panel);
  try {
    runFrames();
    reads = 0;
    panel.dataset['step'] = '1';
    await Promise.resolve();
    runFrames();
    expect(reads).toBe(1);

    reads = 0;
    returnUndefinedOnce = true;
    panel.dataset['step'] = '2';
    await Promise.resolve();
    runFrames();
    expect(reads).toBe(2);
  } finally {
    observer?.disconnect();
    panel.remove();
  }
});

test('a room that changes in the frame after a fit is fitted again, but not without end', async () => {
  const resizes = manualResizes();
  const { view, runFrames } = manualFrames();
  const panel = document.createElement('div');
  document.body.append(panel);
  let room = 390;
  let fitted = 0;
  let reads = 0;
  const read = () => {
    reads += 1;
    fitted = room;
    return fitted;
  };
  const observer = createFitObserver(view, read, {
    passes: 1,
    roomChanged: () => room !== fitted,
  });
  observer?.observe(panel);
  const stopSettle = settleBeforePaint(view, read, { passes: 1 });
  const nextFrame = async () => {
    runFrames();
    resizes.deliver();
    await Promise.resolve();
  };
  try {
    await Promise.resolve();
    expect(fitted).toBe(390);

    room = 312;
    await nextFrame();
    expect(fitted).toBe(312);

    reads = 0;
    await nextFrame();
    expect(reads).toBe(0);

    for (let frame = 0; frame < 22; frame++) {
      room -= 1;
      await nextFrame();
    }
    expect(reads).toBe(21);
  } finally {
    stopSettle();
    observer?.disconnect();
    panel.remove();
    resizes.restore();
  }
});
