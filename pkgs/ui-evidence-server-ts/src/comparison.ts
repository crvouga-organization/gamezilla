import sharp from 'sharp';
import { escapeHtml } from './escape-html';

export const COMPARISON_VIEWPORT = { width: 390, height: 844 } as const;
const LABEL_HEIGHT = 36;
const GAP = 16;
const PADDING = 16;
const PANEL = COMPARISON_VIEWPORT.width;
const BACKGROUND = { r: 24, g: 24, b: 27, alpha: 1 };

export type Shot = {
  readonly buffer: Buffer;
  readonly width: number;
  readonly height: number;
};

function fit(shot: Shot, height: number): Promise<Buffer> {
  return sharp(shot.buffer)
    .resize(PANEL, height, {
      fit: 'contain',
      background: BACKGROUND,
    })
    .png()
    .toBuffer();
}

function label(text: string): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PANEL}" height="${LABEL_HEIGHT}">
    <text x="0" y="24" fill="#f4f4f5" font-family="sans-serif" font-size="16">${escapeHtml(text)}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function composeComparison(
  ours: Shot,
  theirs: Shot,
  ourLabel: string,
  theirLabel: string
): Promise<Buffer> {
  const height = Math.max(ours.height, theirs.height, 1);
  const [ourPanel, theirPanel, ourCaption, theirCaption] = await Promise.all([
    fit(ours, height),
    fit(theirs, height),
    label(ourLabel),
    label(theirLabel),
  ]);
  const width = PADDING * 2 + PANEL * 2 + GAP;
  const canvasHeight = PADDING * 2 + LABEL_HEIGHT + height;
  return sharp({
    create: {
      width,
      height: canvasHeight,
      channels: 4,
      background: BACKGROUND,
    },
  })
    .composite([
      { input: ourCaption, left: PADDING, top: PADDING },
      { input: theirCaption, left: PADDING + PANEL + GAP, top: PADDING },
      { input: ourPanel, left: PADDING, top: PADDING + LABEL_HEIGHT },
      {
        input: theirPanel,
        left: PADDING + PANEL + GAP,
        top: PADDING + LABEL_HEIGHT,
      },
    ])
    .png()
    .toBuffer();
}
