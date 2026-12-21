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
