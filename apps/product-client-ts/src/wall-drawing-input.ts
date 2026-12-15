import { Capacitor, registerPlugin } from '@capacitor/core';

if (Capacitor.getPlatform() === 'android') {
  const drawing = registerPlugin<{ beginStroke(): Promise<void> }>(
    'DrawingInput'
  );
  const board = '[data-game-surface="numberlink"][data-tracing="true"]';
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType !== 'touch' || !event.isPrimary) return;
      if (!(event.target instanceof Element)) return;
      if (!event.target.closest(board)) return;
      void drawing.beginStroke().catch(() => undefined);
    },
    true
  );
}
