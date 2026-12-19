// @io-wall-ok filesystem process environment
import { existsSync, mkdirSync } from 'node:fs';
import { parseNumberlinkAction } from '@libs/numberlink-shared-ts/numberlink-action';
import { numberlinkCatalogPacks } from '@libs/numberlink-shared-ts/numberlink-catalog';
import { numberlinkPuzzleContent } from '@libs/numberlink-shared-ts/numberlink-puzzle-content';
import { PRODUCT } from '@libs/product-identity-shared-ts/product-identity';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import sharp from 'sharp';
import { type Clip, challenges } from './marketing-games';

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
const daily = process.argv.includes('--daily');
const date = new Date().toLocaleDateString('sv-SE', {
  timeZone: 'America/Phoenix',
});
const day = Date.parse(date) / 86400000;
const root = process.env['MARKETING_DIR'] ?? 'dist/marketing';
const folder = daily ? root + '/' + date : root;
mkdirSync(folder, { recursive: true });
const brand =
  process.env['MARKETING_NAME'] ??
  (PRODUCT.brand.domain.endsWith('.example') ? '' : PRODUCT.brand.name);
function label(y: number, size: number, value: string, color = '#ffffff') {
  return `<text x="540" y="${y}" text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-weight="bold" font-size="${size}" fill="${color}">${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</text>`;
}

// Rasterize only the moving middle strip on every frame.
function strip(y: number, height: number, content: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="${height}" viewBox="0 ${y} 1080 ${height}">
    <rect y="${y}" width="1080" height="${height}" fill="#111227"/>${content}</svg>`;
  return sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
}
function numberlink(puzzle: (typeof puzzles)[number]): Clip {
  const { rules } = numberlinkPuzzleContent;
  const board = puzzle.definition;
  let state = rules.initial(board);
  const paths = puzzle.witness.map((move) => {
    if (!state.accepted) throw Error('Invalid board');
    state = rules.apply(board, state.state, move);
    const { cells } = present(parseNumberlinkAction(move), 'move');
    return {
      points: cells.map(({ x, y }) => `${192 + x * 130},${580 + y * 130}`),
    };
  });
  if (!state.accepted || !rules.complete(board, state.state))
    throw Error('Incomplete solution');

  // Draw the other pairs first. Leave the longest route for the viewer.
  paths.sort((a, b) => a.points.length - b.points.length);
  const last = paths.length - 1;
  const routes = paths.map(({ points }, i) => ({
    points,
    color: present(colors[i === last ? 0 : i + 1], 'color'),
    start: i === last ? 6 : (4 * i) / last,
    end: i === last ? 8 : (4 * (i + 1)) / last,
  }));
  const grid = Array.from(
    { length: 36 },
    (_, i) =>
      `<rect x="${131 + (i % 6) * 130}" y="${519 + Math.floor(i / 6) * 130}" width="122" height="122" rx="23" fill="#242741"/>`
  ).join('');

  return {
    name: 'Numberlink',
    hook: 'Find the pink path',
    hint: 'Fill every square. No crossing.',
    answer: 'Did you get it?',
    beats: routes.map((r) => r.end),
    draw(t) {
      const lines = routes.map(({ points, color, start, end }) => {
        const fraction = Math.min(1, (t - start) / (end - start), (10 - t) * 2);
        const length = fraction * (points.length - 1) * 130;
        return length <= 0
          ? ''
          : `<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="44" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${length} 9999"/>`;
      });
      const dots = routes.flatMap(({ points, color, end }, i) =>
        [points[0], points.at(-1)].map(
          (point) =>
            `<g transform="translate(${point})">
       ${i === last ? `<circle r="${51 + 6 * Math.sin(t * 2 * Math.PI)}" fill="${color}" opacity=".28"/>` : ''}
       <circle r="38" fill="${color}"/>
       ${t >= end && t < 9.5 ? '<path d="M-15 0l10 11 20-22" fill="none" stroke="#15142a" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>' : '<circle r="12" fill="#15142a"/>'}
      </g>`
        )
      );
      return grid + lines.join('') + dots.join('');
    },
  };
}
function soundtrack(clip: Clip) {
  // A pluck on each connection, then a resolving chord on the reveal.
  const notes = [
    [0, 294],
    ...(clip.beats ?? [1, 2, 3, 4, 8]).map((end, i) => [
      end,
      present([392, 440, 494, 587, 659, 784][i], 'pitch'),
    ]),
    [5, 330],
    [6, 392],
    [8, 392],
    [8, 587],
  ];
  return notes
    .map(([start, hz]) => {
      const time = `(t-${start})`;
      const phase = `(2*PI*${hz}*${time})`;
      return `if(gte(t,${start}),if(lt(t,8),0.36,0.19)*(sin(${phase})+0.3*sin(2*${phase}))*exp(-5*${time}),0)`;
    })
    .join('+');
}
function encode(output: string, music: string) {
  return Bun.spawn(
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
      `aevalsrc='${music}':s=48000:d=10`,
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-preset',
      'veryfast',
      '-filter_threads',
      '2',
      '-crf',
      '17',
      '-vf',
      'scale=out_color_matrix=bt709,format=yuv420p',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-movflags',
      '+faststart',
      output + '.tmp.mp4',
    ],
    { stdin: 'pipe', stderr: 'inherit' }
  );
}
async function render(clip: Clip, output: string) {
  const header = await strip(
    0,
    480,
    `
    ${label(220, 36, brand ? brand + '   /   ' + clip.name.toUpperCase() : clip.name.toUpperCase(), '#b6b8da')}
    ${label(340, 83, clip.hook, '#ff719b')}
    ${label(422, 44, clip.hint, '#eeeefa')}`
  );
  const reveal = clip.name === 'Sokoban' ? 3 : 6;
  function footer(t: number) {
    const caption =
      t < reveal
        ? 'Reveal in ' + (reveal - t) + 's'
        : t < 8
          ? 'Watch closely'
          : clip.answer;
    return strip(
      1400,
      520,
      label(1480, 58, caption, t >= 8 ? '#83f68b' : '#ffffff')
    );
  }
  function frame(t: number) {
    return strip(
      480,
      920,
      `
    <rect x="107" y="495" width="820" height="820" rx="46" fill="#090a1c"/>
    <g transform="translate(${clip.name === 'Numberlink' ? 0 : 117} ${clip.name === 'Numberlink' ? 0 : 505}) scale(${clip.name === 'Numberlink' ? 1 : Math.min(1, 0.92 + t * 0.25)})">${clip.draw(t)}</g>
    <rect x="167" y="1375" width="700" height="14" rx="7" fill="#353551"/>
    <rect x="167" y="1375" width="${700 * (t < reveal ? 1 - t / reveal : Math.min(1, (t - reveal) / (8 - reveal)))}" height="14" rx="7" fill="${t >= 8 ? '#83f68b' : '#ff5983'}"/>`
    );
  }

  const encoder = encode(output, soundtrack(clip));
  let bottom = await footer(0);
  let pending = frame(0);
  for (let i = 0; i < 300; i++) {
    if (i > 0 && i % 30 === 0) bottom = await footer(i / 30);
    const middle = await pending;
    if (i < 299) pending = frame((i + 1) / 30);
    encoder.stdin.write(header);
    encoder.stdin.write(middle);
    encoder.stdin.write(bottom);
    await encoder.stdin.flush();
  }
  await encoder.stdin.end();
  if (await encoder.exited) throw Error('Video encoding failed');
  renameReplacing(output + '.tmp.mp4', output);
  process.stdout.write(output + '\n');
}
if (daily) {
  const clips = [
    numberlink(present(puzzles[day % puzzles.length], 'daily puzzle')),
    ...challenges(day),
  ];
  for (const clip of clips) {
    const output =
      folder + '/' + clip.name.toLowerCase().replaceAll(' ', '-') + '.mp4';
    if (!existsSync(output)) await render(clip, output);
  }
} else {
  const fresh = puzzles.filter(
    (p) => !existsSync(folder + '/' + p.id + '.mp4')
  );
  const puzzle = fresh[Math.floor(Math.random() * fresh.length)];
  if (!puzzle)
    throw Error('All puzzles rendered. Move previous clips to restart.');
  await render(numberlink(puzzle), folder + '/' + puzzle.id + '.mp4');
}
