import { expect, test } from 'bun:test';
import {
  createFitObserver,
  settleBeforePaint,
} from '@pkgs/ui-root-client-ts/observe-element-resize';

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
