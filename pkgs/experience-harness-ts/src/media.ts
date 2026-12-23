// @io-wall-ok process filesystem
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Manifest, Recording } from './contracts';
import { type InputMark, inputs } from './input-contracts';
import { annotations } from './inputs';

export type Mark = { first: number; last: number; fallback: number };
const fps = 25;
const tolerance = 0.24;
function ff(dir: string, args: string[]) {
  return execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], {
    cwd: dir,
    timeout: 480000,
  });
}
export function decodeVideos(dir: string, m: Manifest) {
  const expected = ['all', ...m.scenario.actors.map((a) => a.id)];
  const failed: string[] = [];
  for (const actor of expected) {
    const track = m.media.find((v) => v.actor === actor);
    if (!track) {
      failed.push(actor + ' missing');
      continue;
    }
    try {
      ff(dir, [
        '-xerror',
        '-abort_on',
        'empty_output',
        '-threads',
        '2',
        '-i',
        track.file,
        '-map',
        '0:v:0',
        '-f',
        'null',
        '-',
      ]);
    } catch {
      failed.push(actor + ' could not decode ' + track.file);
    }
  }
  return {
    expected: expected.length,
    decoded: expected.length - failed.length,
    failed,
  };
}
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function probe(dir: string, file: string) {
  const data: unknown = JSON.parse(
    execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height:format=duration',
        '-of',
        'json',
        file,
      ],
      { cwd: dir, encoding: 'utf8' }
    )
  );
  const format =
    isPlainObject(data) && isPlainObject(data['format'])
      ? data['format']
      : undefined;
  const stream =
    isPlainObject(data) &&
    Array.isArray(data['streams']) &&
    isPlainObject(data['streams'][0])
      ? data['streams'][0]
      : undefined;
  const duration = Number(format?.['duration']);
  if (!(duration > 0) || stream === undefined)
    throw Error('No decodable video: ' + file);
  return {
    width: Number(stream['width']),
    height: Number(stream['height']),
    duration,
  };
}

function isPulsePixel(r: number, g: number, b: number, end: boolean): boolean {
  return b > 195 && (end ? r < 60 && g > 190 : g < 60 && r > 190);
}

function pulse(
  dir: string,
  file: string,
  start: number,
  { end, span = 4 }: { end: boolean; span?: number }
) {
  const pixels = ff(dir, [
    '-ss',
    String(start),
    '-i',
    file,
    '-t',
    String(span),
    '-vf',
    'fps=25,scale=1:1:flags=area,format=rgb24',
    '-f',
    'rawvideo',
    '-',
  ]);
  const bytesPerSecond = fps * 3;
  if (bytesPerSecond <= 0) {
    throw new RangeError('video pulse byte rate must be positive');
  }
  for (let i = 0; i < pixels.length; i += 3) {
    const r = pixels[i] ?? 0,
      g = pixels[i + 1] ?? 0,
      b = pixels[i + 2] ?? 0;
    if (isPulsePixel(r, g, b, end)) return start + i / bytesPerSecond;
  }
  return null;
}
export function alignment(
  mark: Mark,
  start: number | null,
  end: number | null,
  epoch: number
) {
  const offset =
    start === null
      ? (epoch - mark.fallback) / 1000
      : start + (epoch - mark.first) / 1000;
  const drift =
    start === null || end === null
      ? -1
      : end - start - (mark.last - mark.first) / 1000;
  return {
    offset,
    drift,
    sync:
      start !== null &&
      end !== null &&
      Math.abs(drift) <= tolerance &&
      offset >= 0,
  };
}
export function measure(
  dir: string,
  actor: string,
  mark: Mark,
  epoch: number
): Recording {
  const file = actor + '.webm';
  const data = probe(dir, file);
  const start = pulse(dir, file, 0, {
      end: false,
      span: Math.max(4, (mark.first - mark.fallback) / 1000 + 1),
    }),
    end = pulse(dir, file, Math.max(0, Math.floor(data.duration) - 3), {
      end: true,
    });
  return { actor, file, ...data, ...alignment(mark, start, end, epoch) };
}
export function grid(count: number) {
  if (count <= 0) return { columns: 0, rows: 0 };
  const columns = Math.ceil(Math.sqrt(count));
  if (columns <= 0) {
    throw new RangeError('grid columns must be a positive integer');
  }
  return { columns, rows: Math.ceil(count / columns) };
}
const safe = (label: string) => label.replace(/[^a-zA-Z0-9 .,+·–-]/g, ' ');
export function compose(dir: string, m: Manifest, crf: number) {
  renderInputs(dir, m);
  const { columns, rows } = grid(m.media.length);
  const first = m.media[0];
  if (!first) return;
  const { width: w, height: h } = first;
  const header = 44;
  const width = columns * w,
    height = rows * (h + header) + header;
  const { inputs, cells, filters } = gridInputs(m);
  const labels = m.media.map((_, i) => `[c${i}` + ']').join('');
  const stack =
    m.media.length === 1
      ? 'null'
      : `xstack=inputs=${m.media.length}` +
        ':layout=' +
        cells.join('|') +
        ':fill=0x0c1019';
  const title = m.timeline.map(
    (s, i) =>
      `drawtext=fontsize=${Math.min(24, Math.floor(((width - 120) * 1.7) / (s.action.length + s.chapter.length + 8)))}:fontcolor=white:x=14:y=12:text='${safe(`${i + 1}   ` + s.chapter + '   /   ' + s.action)}':enable='gte(t,${s.start})*lt(t,${s.end})'`
  );
  filters.push(
    labels +
      stack +
      ',pad=iw:ih+44:0:0:color=0x0c1019,' +
      [
        ...title,
        "drawtext=text='%{pts\\:hms}':fontcolor=white:fontsize=16:x=w-tw-14:y=h-28",
      ]
        .map((v, i) => (i < title.length ? v.replace('y=12', 'y=h-34') : v))
        .join(',') +
      '[out]'
  );
  writeFileSync(dir + '/filters.txt', filters.join(';\n'));
  encode(dir, inputs, crf);
  validateComposite(m, dir, width, height);
}
function validateComposite(
  m: Manifest,
  dir: string,
  width: number,
  height: number
) {
  const data = probe(dir, 'composite.mp4');
  const drift = data.duration - m.duration;
  const sync =
    Math.abs(drift) < 0.09 &&
    data.width === width &&
    data.height === height &&
    m.media.length === m.scenario.actors.length &&
    m.media.every((v) => v.sync);
  m.media.push({
    ...data,
    actor: 'all',
    ...(m.media.some((v) => v.inputs !== undefined)
      ? { inputs: m.media.reduce((t, v) => t + (v.inputs ?? 0), 0) }
      : {}),
    file: 'composite.mp4',
    offset: 0,
    drift,
    sync,
  });
  if (!sync)
    throw Error(
      'Synchronization check failed. Inspect media offsets and drift.'
    );
}
export async function thumbnails(dir: string, m: Manifest) {
  const shots = m.timeline.flatMap((s) => s.shots);
  if (!shots.length) return;
  for (const s of shots)
    await new Bun.Image(Bun.file(dir + '/' + s.image))
      .resize(384)
      .jpeg()
      .write(dir + '/' + s.thumb);
  const sample = shots.filter((_, i) => i % Math.ceil(shots.length / 24) === 0);
  writeFileSync(
    dir + '/thumbs.txt',
    sample.map((s) => 'file ' + s.thumb).join('\n') + '\n'
  );
  ff(dir, [
    '-f',
    'concat',
    '-i',
    'thumbs.txt',
    '-vf',
    `scale=300:172:force_original_aspect_ratio=decrease,pad=300:172:(ow-iw)/2:(oh-ih)/2,tile=4x${Math.ceil(sample.length / 4)}`,
    '-frames:v',
    '1',
    'contact.jpg',
  ]);
  m.contact = 'contact.jpg';
}
function gridInputs(m: Manifest) {
  const { columns } = grid(m.media.length);
  if (m.media.length === 0 || columns <= 0) {
    return { inputs: [], cells: [], filters: [] };
  }
  const w = m.media[0]?.width ?? 0,
    h = m.media[0]?.height ?? 0,
    header = 44;
  const inputs: string[] = [],
    cells: string[] = [],
    filters: string[] = [];
  for (const [i, rec] of m.media.entries()) {
    const meta = m.scenario.actors.find((a) => a.id === rec.actor);
    const active =
      m.timeline
        .filter((s) => s.active.includes(rec.actor))
        .map((s) => `${`between(t,${s.start}` + ','}${s.end}` + ')')
        .join('+') || '0';
    const label = safe(
      `${rec.actor}    ${String(meta?.name)}    /    ${String(meta?.role)}`
    );
    inputs.push('-threads', '2', '-i', rec.file);
    filters.push(
      `[${i}:v]trim=start=${Math.max(0, rec.offset)},setpts=PTS-STARTPTS,fps=25,tpad=start_mode=clone:start_duration=${Math.max(0, -rec.offset)}:stop_mode=clone:stop_duration=${m.duration},trim=duration=${m.duration},pad=iw:ih+44:0:44:color=0x151a25,drawbox=x=0:y=0:w=iw:h=44:c=0x076a60:t=fill:enable='${active}',drawtext=text='${label}':x=14:y=10:fontsize=${w < 640 ? 16 : 22}:fontcolor=white[c${i}]`
    );
    cells.push(
      `${(i % columns) * w}_${Math.floor(i / columns) * (h + header)}`
    );
  }
  return { inputs, cells, filters };
}
function encode(dir: string, inputs: string[], crf: number) {
  ff(dir, [
    ...inputs,
    '-filter_complex_threads',
    '3',
    '-filter_complex_script',
    'filters.txt',
    '-map',
    '[out]',
    '-c:v',
    'libx264',
    '-threads',
    '5',
    '-preset',
    'veryfast',
    '-crf',
    String(crf),
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    'composite.mp4',
  ]);
}

function renderInputs(dir: string, m: Manifest) {
  const path = dir + '/inputs.json';
  if (!existsSync(path)) return;
  const { events } = inputs.parse(JSON.parse(readFileSync(path, 'utf8')));
  for (const rec of m.media) {
    const marks = events.filter(
      (e) => e.actor === rec.actor && e.at <= m.duration
    );
    if (!marks.length) {
      rec.inputs = 0;
      continue;
    }
    renderActor(dir, rec, marks);
  }
}
function renderActor(dir: string, rec: Recording, marks: InputMark[]) {
  if (!/^[a-zA-Z0-9_-]+$/.test(rec.actor))
    throw Error('Invalid actor for recording');
  const script = rec.actor + '.ass';
  const file = 'pointer-' + rec.actor + '.webm';
  writeFileSync(dir + '/' + script, annotations(marks, rec));
  ff(dir, [
    '-threads',
    '1',
    '-i',
    rec.actor + '.webm',
    '-filter_threads',
    '1',
    '-vf',
    'ass=' + script,
    '-an',
    '-c:v',
    'libvpx',
    '-deadline',
    'realtime',
    '-cpu-used',
    '7',
    '-threads',
    '2',
    '-qmin',
    '0',
    '-qmax',
    '40',
    '-crf',
    '7',
    '-b:v',
    '3M',
    file,
  ]);
  const encoded = probe(dir, file);
  if (
    encoded.width !== rec.width ||
    encoded.height !== rec.height ||
    Math.abs(encoded.duration - rec.duration) > 0.041
  )
    throw Error(
      'Input cues changed video dimensions or duration for ' + rec.actor
    );
  rec.file = file;
  rec.inputs = marks.length;
}
