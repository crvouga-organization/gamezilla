import { createHash } from 'node:crypto';
import sharp from 'sharp';

const COLUMNS = 9;
const ROWS = 8;

export function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function differenceHash(bytes: Uint8Array): Promise<string> {
  const pixels = await sharp(bytes)
    .greyscale()
    .resize(COLUMNS, ROWS, { fit: 'fill' })
    .raw()
    .toBuffer();
  let bits = '';
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS - 1; column += 1) {
      const at = row * COLUMNS + column;
      bits += (pixels[at] ?? 0) < (pixels[at + 1] ?? 0) ? '1' : '0';
    }
  }
  return BigInt(`0b${bits}`).toString(16).padStart(16, '0');
}

export async function toEvidenceImage(png: Uint8Array): Promise<Buffer> {
  return sharp(png)
    .resize({ width: 1280, withoutEnlargement: true })
    .webp({ quality: 72, effort: 5 })
    .toBuffer();
}
