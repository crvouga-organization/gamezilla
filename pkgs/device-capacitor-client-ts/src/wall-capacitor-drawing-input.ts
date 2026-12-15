import { Capacitor, registerPlugin } from '@capacitor/core';

type DrawingInput = {
  beginStroke(): Promise<void>;
};

if (Capacitor.getPlatform() === 'android') {
  const drawing = registerPlugin<DrawingInput>('DrawingInput');
  document.addEventListener('drawingstart', () => {
    void drawing.beginStroke().catch(() => undefined);
  });
}
