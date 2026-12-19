// @io-wall-ok filesystem process environment
import { existsSync, mkdirSync } from 'node:fs';
import { parseNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-action';
import { numberlinkCatalogPacks } from '@libs/numberlink-shared-ts/numberlink-catalog';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import sharp from 'sharp';

const colors = [
  '#ff5983',
  '#54eaff',
  '#ffda54',
  '#a886ff',
  '#83f68b',
  '#ff944c',
];
const puzzles = numberlinkCatalogPacks
  .filter((pack) =>
    ['numberlink-garden-plots', 'numberlink-slow-turns'].includes(pack.id)
  )
  .flatMap((pack) => pack.puzzles);
const folder = 'dist/marketing';
mkdirSync(folder, { recursive: true });
const fresh = puzzles.filter((p) => !existsSync(`${folder}/${p.id}.mp4`));
const puzzle = fresh[Math.floor(Math.random() * fresh.length)];
if (!puzzle)
  throw Error('All puzzles rendered. Move previous clips to restart.');
const title = puzzle.title.toUpperCase();
const output = `${folder}/${puzzle.id}.mp4`;
const brand =
  process.env['MARKETING_NAME'] ??
  (PRODUCT.brand.domain.endsWith('.example') ? '' : PRODUCT.brand.name);
const { rules } = numberlinkPuzzleContent;
const board = puzzle.definition;
let state = rules.initial(board);
const paths = puzzle.witness.map((move, i) => {
  if (!state.accepted) throw Error('Invalid board');
  state = rules.apply(board, state.state, move);
  const { cells } = present(parseNumberlinkAction(move), 'move');
  return {
    color: present(colors[i], 'color'),
    points: cells.map(({ x, y }) => `${205 + x * 134},${585 + y * 134}`),
  };
});
if (!state.accepted || !rules.complete(board, state.state))
  throw Error('Incomplete solution');

function label(y: number, size: number, value: string, color = '#ffffff') {
  return `<text x="540" y="${y}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-weight="bold" font-size="${size}" fill="${color}">${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</text>`;
}

function frame(t: number) {
  const progress = ((t - 4) * paths.length) / 6;
  const done = t >= 10;
  const lines = paths.map(({ points, color }, i) => {
    const length = Math.min(1, progress - i) * (points.length - 1) * 134;
    return length <= 0
      ? ''
      : `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="44" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${length} 9999"/>`;
  });
  const dots = paths.flatMap(({ points, color }, i) =>
    [points[0], points.at(-1)].map(
      (point) =>
        `<g transform="translate(${point})"><circle r="47" fill="${color}" opacity=".17"/><circle r="37" fill="${color}"/><circle r="${progress >= i + 1 ? 15 : 9}" fill="#10152a"/></g>`
    )
  );
  const grid = Array.from(
    { length: 36 },
    (_, i) =>
      `<rect x="${142 + (i % 6) * 134}" y="${522 + Math.floor(i / 6) * 134}" width="126" height="126" rx="24" fill="#222943"/>`
  );
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920">
    <defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#25204a"/><stop offset="1" stop-color="#080d1d"/></linearGradient></defs>
    <rect width="1080" height="1920" fill="url(#bg)"/>
    ${label(238, 36, 'NUMBERLINK   /   ' + title, '#a8a3ff')}
    ${label(354, 84, done ? 'Did you get it?' : 'Link every pair')}
    ${label(425, 41, 'Fill the grid. No crossing.', '#d2d5ed')}
    <rect x="118" y="498" width="844" height="844" rx="48" fill="#10152a"/>
    ${grid.join('')}${lines.join('')}${dots.join('')}
    <rect x="180" y="1400" width="720" height="12" rx="6" fill="#343858"/>
    <rect x="180" y="1400" width="${720 * (t < 4 ? 1 - t / 4 : Math.min(1, progress / paths.length))}" height="12" rx="6" fill="#83f68b"/>
    ${label(1510, 56, t < 4 ? 'Reveal in ' + Math.ceil(4 - t) + 's' : done ? 'Solved!' : Math.floor(progress) + ' / ' + paths.length + ' pairs', '#83f68b')}
    ${label(1610, 42, brand || 'Play Numberlink', '#d2d5ed')}
  </svg>`);
}

// Short plucked notes on the countdown and each connection.
const notes = [
  0,
  1,
  2,
  3,
  4,
  ...paths.map((_, i) => 4 + (6 * (i + 1)) / paths.length),
];
const music = notes
  .map((start, i) => {
    const time = `(t-${start})`;
    const hz = i < 4 ? 330 : [392, 494, 587, 659, 784, 988, 1175][i - 4];
    return `if(gte(t,${start}),0.32*sin(2*PI*${hz}*${time})*exp(-7*${time}),0)`;
  })
  .join('+');
const encoder = Bun.spawn(
  [
    'ffmpeg',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'rawvideo',
    '-s',
    '1080x1920',
    '-pix_fmt',
    'rgb24',
    '-framerate',
    '30',
    '-i',
    '-',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='${music}':s=48000:d=12`,
    '-c:v',
    'libx264',
    '-threads',
    '4',
    '-preset',
    'veryfast',
    '-crf',
    '17',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-movflags',
    '+faststart',
    output + '.tmp.mp4',
  ],
  { stdin: 'pipe', stderr: 'inherit' }
);
for (let i = 0; i < 360; i++) {
  encoder.stdin.write(
    await sharp(frame(i / 30))
      .removeAlpha()
      .raw()
      .toBuffer()
  );
  await encoder.stdin.flush();
}
await encoder.stdin.end();
if (await encoder.exited) throw Error('Video encoding failed');
renameReplacing(output + '.tmp.mp4', output);
process.stdout.write(output + '\n');
