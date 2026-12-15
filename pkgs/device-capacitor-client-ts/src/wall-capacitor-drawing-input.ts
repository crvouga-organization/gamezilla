// @io-wall-ok platform
import { Capacitor, registerPlugin } from '@capacitor/core';

type DrawingInput = {
  beginStroke(): Promise<void>;
  setBounds(bounds: {
    left: number;
    top: number;
    right: number;
    bottom: number;
  }): Promise<void>;
};

function trackBoards(drawing: DrawingInput) {
  const boards = new Set<HTMLElement>();
  function update() {
    const box = [...boards].at(-1)?.getBoundingClientRect();
    const scale = window.devicePixelRatio;
    void drawing
      .setBounds({
        left: (box?.left ?? 0) * scale,
        top: (box?.top ?? 0) * scale,
        right: (box?.right ?? 0) * scale,
        bottom: (box?.bottom ?? 0) * scale,
      })
      .catch(() => undefined);
  }
  document.addEventListener('drawingboard', (event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('board' in detail)) return;
    const { board } = detail;
    if (!(board instanceof HTMLElement) || !('active' in detail)) return;
    event.preventDefault();
    if (detail.active === true) boards.add(board);
    else boards.delete(board);
    update();
  });
}

if (Capacitor.getPlatform() === 'android') {
  const drawing = registerPlugin<DrawingInput>('DrawingInput');
  trackBoards(drawing);
  document.addEventListener('drawingstart', () => {
    void drawing.beginStroke().catch(() => undefined);
  });
}
