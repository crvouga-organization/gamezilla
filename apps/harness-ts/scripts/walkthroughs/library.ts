// @io-wall-ok filesystem network

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { executionId, files } from '@pkgs/experience-harness-ts/artifacts';
import { compare } from '@pkgs/experience-harness-ts/compare';
import {
  coverageReport,
  type Feedback,
  feedback,
  type Library,
  type Manifest,
  manifest,
  type Scenario,
} from '@pkgs/experience-harness-ts/contracts';
import { coverage } from '@pkgs/experience-harness-ts/coverage';
import { screenReport } from '@pkgs/experience-harness-ts/screen-report';
import { version } from '@pkgs/experience-harness-ts/version';
import { removeTree } from '@pkgs/fs-server-ts/remove-tree';
import { renameReplacing } from '@pkgs/fs-server-ts/rename-replacing';
import { root, storage } from './environment';

export function readLibrary(specs: Scenario[]): Library {
  mkdirSync(storage, { recursive: true });
  const runs: Manifest[] = [],
    problems: string[] = [],
    notes: Feedback[] = [];
  for (const dir of new Bun.Glob('*/*/*/').scanSync({
    cwd: storage,
    onlyFiles: false,
  })) {
    const run = dir.replace(/\/$/, '');
    try {
      const m = manifest.parse(
        JSON.parse(readFileSync(join(storage, run, 'manifest.json'), 'utf8'))
      );
      if (m.run !== run) throw Error('Run path mismatch');
      const lost = files(m).filter((f) => !existsSync(join(storage, run, f)));
      if (lost.length && m.status !== 'running') {
        problems.push(`${run + ' missing '}${lost.length}` + ' files');
        m.media = m.media.filter((v) => !lost.includes(v.file));
        m.status = 'failed';
      }
      runs.push(m);
      const path = join(storage, run, 'feedback.json');
      if (existsSync(path))
        notes.push(
          ...feedback.array().parse(JSON.parse(readFileSync(path, 'utf8')))
        );
    } catch (e) {
      problems.push(run + ' · ' + String(e).slice(0, 120));
    }
  }
  runs.sort((a, b) => b.started.localeCompare(a.started, 'en'));
  const v = version();
  return {
    schema: 1,
    version: v,
    runs,
    coverage: coverage(specs, runs, v, notes),
    problems,
    feedback: notes,
  };
}
export function noteTarget(lib: Library, data: unknown) {
  const note = feedback.parse(data);
  const m = lib.runs.find(
    (r) =>
      r.run === note.run &&
      r.scenario.id === note.scenario &&
      r.version.revision === note.version
  );
  const step = m?.timeline.find((s) => s.id === note.step);
  if (
    !m ||
    !step ||
    note.at < step.start - 0.002 ||
    note.at > step.end + 0.05 ||
    note.expected !== step.expected
  )
    throw Error('Invalid feedback target');
  const shot = step.shots.find((c) => c.actor === note.actor);
  if (note.actor !== 'all' && !shot) throw Error('Unknown perspective');
  const images = shot?.image ?? step.shots.map((c) => c.image).join(', ');
  if (images !== note.image) throw Error('Unknown image');
  return { m, note };
}
function saveNote(lib: Library, data: unknown) {
  const { m, note } = noteTarget(lib, data);
  const path = join(storage, m.run, 'feedback.json');

  const notes = lib.feedback.filter((n) => n.run === note.run);
  writeFileSync(path + '.tmp', JSON.stringify([...notes, note], null, 2));
  renameReplacing(path + '.tmp', path);
}
export function clean(lib: Library, days: number, now: string) {
  if (!Number.isFinite(days) || days < 1 || lib.problems.length)
    throw Error('Check retention days and library integrity before cleanup');
  const cutoff = Date.parse(now) - days * 86400000;
  if (!Number.isFinite(cutoff)) throw Error('Invalid retention cutoff');
  for (const m of lib.runs) {
    if (
      m.status === 'running' ||
      lib.feedback.some((n) => n.run === m.run) ||
      Date.parse(m.started) >= cutoff
    )
      continue;
    if (!/^[a-f0-9-]+\/[a-z0-9-]+\/[a-f0-9-]{36}$/.test(m.run)) continue;
    removeTree(join(storage, m.run));
  }
}

export function saveResult(dir: string, result: Manifest) {
  const path = join(dir, 'manifest.json');
  writeFileSync(path + '.tmp', JSON.stringify(result, null, 2));
  renameReplacing(path + '.tmp', path);
}
export function report(specs: Scenario[]) {
  const lib = readLibrary(specs);
  mkdirSync(storage, { recursive: true });
  const path = join(storage, 'coverage.json');
  const temp = path + '.' + executionId();
  writeFileSync(
    temp,
    JSON.stringify(
      coverageReport.parse({
        schema: 1,
        registry: specs,
        version: lib.version,
        coverage: lib.coverage,
        problems: lib.problems,
      }),
      null,
      2
    )
  );
  renameReplacing(temp, path);
  return lib;
}

const missing = () => new Response('Unavailable', { status: 404 });
function comparison(lib: Library, params: URLSearchParams) {
  const a = lib.runs.find((r) => r.run === params.get('before')),
    b = lib.runs.find((r) => r.run === params.get('after'));
  if (!a || !b || a.scenario.id !== b.scenario.id) return missing();
  return Response.json(compare(a, b));
}
async function artifact(lib: Library, key: string, request: Request) {
  const name = key.slice(key.lastIndexOf('/') + 1);
  const m = lib.runs.find((m) => m.run + '/' + name === key);
  if (
    !m ||
    !files(m).includes(name) ||
    !/^[-\w]+\.(mp4|webm|jpg|json|zip)$/.test(name)
  )
    return missing();
  const file = Bun.file(join(storage, key));
  if (!(await file.exists())) return missing();
  const range = request.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/);
  const headers = {
    'Accept-Ranges': 'bytes',
    'Content-Type': file.type,
    'X-Content-Type-Options': 'nosniff',
  };
  if (!range) return new Response(file, { headers });
  const first = Number(range[1]),
    last = range[2] ? Math.min(Number(range[2]), file.size - 1) : file.size - 1;
  if (first > last) return new Response(null, { status: 416 });
  return new Response(file.slice(first, last + 1), {
    status: 206,
    headers: {
      ...headers,
      'Content-Range': `${`${`bytes ${first}` + '-'}${last}` + '/'}${file.size}`,
    },
  });
}
const evidence = join(root, '.cache/experience-coverage');
const reportPath = join(evidence, 'report.json');
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');

function localFile(path: string) {
  return (
    existsSync(path) && realpathSync(path) === path && statSync(path).isFile()
  );
}

function readPng(digest: string) {
  const file = join(evidence, 'images', digest + '.png');
  if (!localFile(file)) return undefined;
  const bytes = readFileSync(file);
  if (
    !bytes.subarray(0, 8).equals(pngSignature) ||
    new Bun.CryptoHasher('sha256').update(bytes).digest('hex') !==
      digest.toLowerCase()
  )
    return undefined;
  return bytes;
}

function screenImage(digest: string) {
  const bytes = readPng(digest);
  if (!bytes) return missing();
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/png',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, immutable, max-age=31536000',
    },
  });
}

function readScreenReport() {
  const data = screenReport.parse(JSON.parse(readFileSync(reportPath, 'utf8')));
  const allowed = new Set<string>();
  const rejected = new Set<string>();
  function valid(digest: string) {
    if (!allowed.has(digest) && !rejected.has(digest)) {
      if (readPng(digest)) allowed.add(digest);
      else rejected.add(digest);
    }
    return allowed.has(digest);
  }
  for (const row of data.rows) {
    if (row.image && !valid(row.image)) delete row.image;
    if (row.previousImage && !valid(row.previousImage))
      delete row.previousImage;
    if (row.status === 'pass' && !row.image) {
      row.status = 'unverified';
      row.reason =
        'Pass reported without an available screenshot. ' + row.reason;
    }
  }
  return { data, allowed };
}

function screenDigest(path: string) {
  return (
    /^\/experience-coverage\/images\/([a-f0-9]{64})\.png$/i.exec(path)?.[1] ??
    ''
  );
}
function screenEvidence() {
  let stamp = '';
  let images = new Set<string>();
  return function serve(path: string) {
    const reportRequest = path === '/experience-coverage/report.json';
    const digest = screenDigest(path);
    if (!reportRequest && !digest) return missing();
    try {
      if (!localFile(reportPath)) return missing();
      const { ino, mtimeNs, size } = statSync(reportPath, { bigint: true });
      const current = [ino, mtimeNs, size].join('/');
      if (reportRequest || stamp !== current) {
        const { data, allowed } = readScreenReport();
        images = allowed;
        stamp = current;
        if (reportRequest)
          return Response.json(data, {
            headers: { 'Cache-Control': 'no-store' },
          });
      }
      if (!images.has(digest)) return missing();
      return screenImage(digest);
    } catch {
      return reportRequest
        ? new Response('Invalid screen report', { status: 422 })
        : missing();
    }
  };
}
function read(lib: Library, url: URL, req: Request) {
  const path = url.pathname;
  if (path === '/library')
    return Response.json(lib, { headers: { 'cache-control': 'no-store' } });
  if (path === '/compare') return comparison(lib, url.searchParams);
  if (path.startsWith('/media/')) return artifact(lib, path.slice(7), req);
  if (path !== '/' && !/^\/assets\/[\w.-]+$/.test(path)) return missing();
  return new Response(
    Bun.file(
      join(
        root,
        'apps/review-harness-ts/.cache/dist',
        path === '/' ? 'index.html' : path
      )
    )
  );
}
export function review(specs: Scenario[], port = 4318) {
  let lib = readLibrary(specs);
  const screens = screenEvidence();
  const origins = new Set([
    `http://127.0.0.1:${port}`,
    `http://localhost:${port}`,
  ]);
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    maxRequestBodySize: 64000,
    async fetch(req) {
      const url = new URL(req.url);
      if (!origins.has(url.origin)) return missing();
      if (
        req.method === 'POST' &&
        url.pathname === '/feedback' &&
        req.headers.get('origin') === url.origin
      ) {
        try {
          const data = await req.json();
          lib = readLibrary(specs);
          saveNote(lib, data);
          return Response.json({ saved: true });
        } catch {
          return new Response('Cannot save note', { status: 400 });
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return missing();
      if (url.pathname.startsWith('/experience-coverage/'))
        return screens(url.pathname);
      if (url.pathname === '/library') lib = readLibrary(specs);
      return read(lib, url, req);
    },
  });
}
