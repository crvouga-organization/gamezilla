import { Capacitor, registerPlugin } from '@capacitor/core';

type DrawingInput = {
  beginStroke(): Promise<void>;
};

export function connectDrawingInput(target: Document) {
  if (Capacitor.getPlatform() !== 'android') return;
  const drawing = registerPlugin<DrawingInput>('DrawingInput');
  const begin = () => {
    void drawing.beginStroke().catch(() => undefined);
  };
  target.addEventListener('drawingstart', begin);
  return () => target.removeEventListener('drawingstart', begin);
}
