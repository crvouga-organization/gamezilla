// @io-wall-ok filesystem network
import { join } from 'node:path';
import type { Library, Scenario } from '@pkgs/experience-harness-ts/contracts';
import { compare } from './compare';
import { root, storage } from './environment';
import { files, readLibrary, saveNote } from './library';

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
      'Content-Range': 'bytes ' + first + '-' + last + '/' + file.size,
    },
  });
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
  const origins = new Set([
    'http://127.0.0.1:' + port,
    'http://localhost:' + port,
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
      if (url.pathname === '/library') lib = readLibrary(specs);
      return read(lib, url, req);
    },
  });
}
