// @io-wall-ok filesystem process
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { GAME_DEFINITIONS } from '@libs/games-shared-ts/game-plugins';
import { videoPalette as palette } from '@libs/ui-identity-harness-ts/artwork';
import { present } from '@pkgs/assert-root-shared-ts/present';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import sharp from 'sharp';
import { packageFamilyProblems } from '../src/conformance-enrollment';
import {
  numberlinkReplay,
  videoPuzzles as puzzles,
} from '../src/puzzle-replays';
import { brand, daily, day, folder } from './marketing-config';
import { type Clip, challenges } from './marketing-games';

const colors = [
  palette.pink,
  palette.blue,
  palette.gold,
  palette.purple,
  palette.green,
  palette.orange,
];
mkdirSync(folder, { recursive: true });
function label(y: number, size: number, value: string, color = palette.white) {
  return `<text x="540" y="${y}" text-anchor="middle" font-family="${palette.font},sans-serif" font-weight="bold" font-size="${size}" fill="${color}">${value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</text>`;
}

const template = readFileSync(
  new URL('./marketing.svg', import.meta.url),
  'utf8'
);
function strip(y: number, height: number, content: string) {
  const svg = template
    .replaceAll('{height}', String(height))
    .replaceAll('{y}', String(y))
    .replace('{background}', palette.ink)
    .replace('<!--content-->', () => content);
  return sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
}
function numberlink(puzzle: (typeof puzzles)[number]): Clip {
  const solution = numberlinkReplay(puzzle);
  const size = Math.sqrt(solution.flat().length);
  const paths = solution.map((cells) => ({
    points: cells.map(({ x, y }) => `${65 + x * 130},${65 + y * 130}`),
  }));
  paths.sort((a, b) => a.points.length - b.points.length);
  const last = paths.length - 1;
  const routes = paths.map(({ points }, i) => ({
    points,
    color: present(colors[i === last ? 0 : i + 1], 'color'),
    start: i === last ? 6 : (4 * i) / last,
    end: i === last ? 8 : (4 * (i + 1)) / last,
  }));
  const grid = Array.from(
    { length: size * size },
    (_, i) =>
      `<rect x="${4 + (i % size) * 130}" y="${4 + Math.floor(i / size) * 130}" width="122" height="122" rx="23" fill="${palette.tile}"/>`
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
       ${t >= end && t < 9.5 ? `<polyline points="-15,0 -5,11 15,-11" fill="none" stroke="${palette.marker}" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>` : `<circle r="12" fill="${palette.marker}"/>`}
      </g>`
        )
      );
      return `<g transform="translate(10 10) scale(${6 / size})">${grid}${lines.join('')}${dots.join('')}</g>`;
    },
  };
}
function soundtrack(clip: Clip) {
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
    ${label(220, 36, brand ? brand + '   /   ' + clip.name.toUpperCase() : clip.name.toUpperCase(), palette.muted)}
    ${label(340, 83, clip.hook, palette.headline)}
    ${label(422, 44, clip.hint, palette.hint)}`
  );
  const reveal = clip.name === 'Sokoban' ? 3 : 6;
  function footer(t: number) {
    const caption =
      t < reveal
        ? `Reveal in ${reveal - t}` + 's'
        : t < 8
          ? 'Watch closely'
          : clip.answer;
    return strip(
      1400,
      520,
      label(1480, 58, caption, t >= 8 ? palette.green : palette.white)
    );
  }
  function frame(t: number) {
    return strip(
      480,
      920,
      `
    <rect x="107" y="495" width="820" height="820" rx="46" fill="${palette.board}"/>
    <g transform="translate(117 505) scale(${Math.min(1, 0.92 + t * 0.25)})">${clip.draw(t)}</g>
    <rect x="167" y="1375" width="700" height="14" rx="7" fill="${palette.track}"/>
    <rect x="167" y="1375" width="${700 * (t < reveal ? 1 - t / reveal : Math.min(1, (t - reveal) / (8 - reveal)))}" height="14" rx="7" fill="${t >= 8 ? palette.green : palette.pink}"/>`
    );
  }

  const encoder = encode(output, soundtrack(clip));
  let bottom = await footer(0);
  let pending = frame(0);
  for (let i = 0; i < 300; i++) {
    if (i > 0 && i % 30 === 0) bottom = await footer(i / 30);
    const middle = await pending;
    if (i < 299) pending = frame((i + 1) / 30);
    await encoder.stdin.write(header);
    await encoder.stdin.write(middle);
    await encoder.stdin.write(bottom);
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
  const slug = (clip: Clip) => clip.name.toLowerCase().replaceAll(' ', '-');
  const problems = packageFamilyProblems(
    GAME_DEFINITIONS.map((mode) => mode.registration?.rules ?? { id: mode.id }),
    clips.map(slug)
  );
  if (problems.length) throw Error(problems.join('\n'));
  for (const clip of clips) {
    const output = folder + '/' + slug(clip) + '.mp4';
    if (!existsSync(output)) await render(clip, output);
  }
} else {
  const fresh = puzzles.filter(
    (p) => !existsSync(folder + '/' + p.id + '.mp4')
  );
  const puzzle = fresh[day % fresh.length];
  if (!puzzle)
    throw Error('All puzzles rendered. Move previous clips to restart.');
  await render(numberlink(puzzle), folder + '/' + puzzle.id + '.mp4');
}
