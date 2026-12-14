import { browserScreenshotPort } from './private-screenshot';
import { browserVideoCompressionPort } from './private-video';

export function captureEvidence(document: Document) {
  return {
    screenshot: browserScreenshotPort(document),
    compressVideo: browserVideoCompressionPort(document),
  };
}

type HostWindow = Window & typeof globalThis;

export function savePicture(window: HostWindow, url: string): void {
  const link = window.document.createElement('a');
  link.href = url;
  link.download =
    new URL(url, window.location.href).pathname.split('/').pop() ?? '';
  link.click();
}

async function asPng(window: Window, source: Blob): Promise<Blob> {
  const bitmap = await window.createImageBitmap(source);
  const canvas = window.document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  try {
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No picture'))),
      'image/png'
    )
  );
}

export async function copyPicture(
  window: HostWindow,
  source: Blob
): Promise<boolean> {
  try {
    const png = await asPng(window, source);
    await window.navigator.clipboard.write([
      new window.ClipboardItem({ 'image/png': png }),
    ]);
    return true;
  } catch {
    return false;
  }
}

export type EvidenceDraft = {
  readonly phase: 'draft' | 'sending' | 'done';
  readonly screenshots: readonly {
    readonly id: string;
    readonly url: string | null;
  }[];
  readonly attachments: readonly {
    readonly id: string;
    readonly name: string;
    readonly size: number;
  }[];
  readonly adding: number;
  readonly compressing?: boolean | undefined;
  onRemoveAttachment(id: string): void;
  onRemoveScreenshot(id: string): void;
  onSend(): void;
};
