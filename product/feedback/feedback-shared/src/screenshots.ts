export const MAX_SCREENSHOTS = 4;
export const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024;
export const MAX_IMAGE_SOURCE_BYTES = 25 * 1024 * 1024;
export const SCREENSHOT_TYPE = /^image\/(png|jpeg|webp)$/;

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];

function holds(bytes: Uint8Array, mark: readonly number[], at = 0): boolean {
  return mark.every((byte, index) => bytes[at + index] === byte);
}

export function pictureType(bytes: Uint8Array): string | null {
  if (holds(bytes, PNG)) return 'image/png';
  if (holds(bytes, JPEG)) return 'image/jpeg';
  return holds(bytes, RIFF) && holds(bytes, WEBP, 8) ? 'image/webp' : null;
}

export type ScreenshotFile = {
  readonly contentType: string;
  readonly bytes: Uint8Array;
};

export type Screenshot = {
  readonly contentType: string;
  readonly size: number;
  readonly url: string;
};
