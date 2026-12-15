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
  const observer = new ResizeObserver(update);
  document.addEventListener('drawingboard', (event) => {
    if (!(event instanceof CustomEvent)) return;
    const detail: unknown = event.detail;
    if (!detail || typeof detail !== 'object' || !('board' in detail)) return;
    const { board } = detail;
    if (!(board instanceof HTMLElement) || !('active' in detail)) return;
    const active = detail.active === true;
    if (active) {
      boards.add(board);
      observer.observe(board);
      window.addEventListener('scroll', update, true);
      window.addEventListener('resize', update);
    } else {
      boards.delete(board);
      observer.unobserve(board);
      if (!boards.size) {
        window.removeEventListener('scroll', update, true);
        window.removeEventListener('resize', update);
      }
      update();
    }
  });
}

if (Capacitor.getPlatform() === 'android') {
  const drawing = registerPlugin<DrawingInput>('DrawingInput');
  trackBoards(drawing);
  document.addEventListener('drawingstart', () => {
    void drawing.beginStroke().catch(() => undefined);
  });
}
