import { expect, test } from 'bun:test';
import { scheduleFrameBatch } from '@platform/ui-client/observe-element-resize';
import { bindWordPointers } from '../src/word-tile-board/word-tile-navigation';

function drag() {
  const host = document.createElement('div');
  document.body.append(host);
  const previews: number[] = [];
  const drops: number[] = [];
  const stop = bindWordPointers(host, () => ({
    move: (p) => previews.push(p.x),
    release: (p) => drops.push(p.x),
    cancel: () => undefined,
  }));
  const pointer = (type: string, x: number, pointerId = 1) => {
    host.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: pointerId === 1,
        pointerType: 'touch',
        pointerId,
        button: 0,
        clientX: x,
      })
    );
  };
  pointer('pointerdown', 0);
  return {
    pointer,
    previews,
    drops,
    dispose() {
      stop();
      host.remove();
    },
  };
}

const paint = () =>
  new Promise<void>((resolve) => scheduleFrameBatch(window, resolve, 'write'));

test('a burst of tile moves previews only the last target and drops immediately at release', async () => {
  const session = drag();
  try {
    for (let x = 6; x <= 45; x++) session.pointer('pointermove', x);
    await paint();
    expect(session.previews).toEqual([45]);
    session.pointer('pointermove', 80);
    session.pointer('pointerup', 91);
    expect(session.drops).toEqual([91]);
    await paint();
    expect(session.previews).toEqual([45]);
  } finally {
    session.dispose();
  }
});

test('a second touch or unmount cancels an unpainted tile preview', async () => {
  const session = drag();
  try {
    session.pointer('pointermove', 12);
    session.pointer('pointerdown', 20, 2);
    session.pointer('pointerup', 12);
    session.pointer('pointerup', 20, 2);
    await paint();
    expect(session.previews).toEqual([]);
    expect(session.drops).toEqual([]);
    session.pointer('pointerdown', 10);
    session.pointer('pointermove', 21);
  } finally {
    session.dispose();
  }
  await paint();
  expect(session.previews).toEqual([]);
});
