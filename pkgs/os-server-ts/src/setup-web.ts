// @io-wall-ok network timers
import css from './pico';
import { reportSetup, setupPort } from './setup-command';
import { session, token } from './setup-session';
import { escape, SetupError, type Tool } from './tool-form';
import { serveTailnet, type Tailnet, toolRemote } from './tool-tailnet';

type Options = Tool & {
  port?: number;
  ttl?: number;
  now?: () => number;
};

const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
};

function document(title: string, html: string, csrf: string, action = '') {
  const control = '<input type="hidden" name="_csrf" value="' + csrf + '">';
  const form =
    '<form method="post" action="' +
    action +
    '" autocomplete="off" enctype="multipart/form-data">' +
    control;
  const content = csrf
    ? form +
      html +
      '</form>' +
      form +
      '<button class="secondary" name="_cancel" value="yes">Cancel</button></form>'
    : html;
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      escape(title) +
      '</title><style>' +
      css +
      '</style></head><body><main><h1>' +
      escape(title) +
      '</h1>' +
      content +
      '</main></body></html>',
    { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

const reject = (status: number) => new Response(null, { status, headers });
type Session = ReturnType<typeof session>;
const redirect = (s: Session) =>
  new Response(null, {
    status: 303,
    headers: { ...headers, Location: s.path },
  });
type Finish = (code: number, delay: number) => void;

function claim({ s, options, remote }: Context) {
  s.claimed = true;
  const res = remote
    ? document(options.title, options.view(), s.csrf, s.path)
    : redirect(s);
  res.headers.set(
    'Set-Cookie',
    s.cookie +
      '; HttpOnly; SameSite=Lax; Path=' +
      s.path +
      '; Max-Age=' +
      Math.ceil(s.ttl / 1000) +
      (remote ? '; Secure' : '')
  );
  return res;
}

function resultPage({ s, options, finish }: Context, direct = false) {
  if (s.busy) return reject(409);
  if (s.outcome === undefined)
    return document(options.title, s.message + options.view(), s.csrf);
  if (s.download)
    return document(
      options.title,
      s.message +
        (direct
          ? '<form method="post" enctype="multipart/form-data"><input type="hidden" name="_csrf" value="' +
            s.csrf +
            '"><button name="_download" value="yes">Download signed bundle within two minutes</button></form>'
          : '<p><a href="' +
            s.path +
            '/bundle">Download signed bundle within two minutes</a></p>'),
      ''
    );
  finish(s.outcome, 250);
  return document(options.title, s.message, '');
}

async function apply(
  s: Session,
  data: FormData,
  options: Options,
  finish: Finish
) {
  s.csrf = token();
  if (data.has('_cancel')) {
    s.message = '<p>Cancelled. No further actions will run.</p>';
    finish(2, 5000);
    return;
  }
  try {
    const result = await options.submit(data);
    s.message = result.html;
    s.download = result.download;
    if (result.done) finish(result.failed ? 1 : 0, s.download ? 120000 : 5000);
  } catch (error) {
    const detail =
      error instanceof SetupError
        ? error.message
        : 'Operation failed. Check access, installed tools and existing changes before retrying.';
    s.message = '<article role="alert">' + escape(detail) + '</article>';
  }
}

type Context = {
  remote: Tailnet | undefined;
  s: Session;
  options: Options;
  finish: Finish;
};
async function submit(
  ctx: Context,
  request: Request,
  listener: Bun.Server<undefined>
) {
  const { s, options, finish } = ctx;
  if (s.busy || !acceptsSubmission(s)) return reject(409);
  const invalid = validatePost(request, origin(listener.url, ctx.remote));
  if (invalid) return invalid;
  s.busy = true;
  try {
    const data = await request.formData().catch(() => null);
    if (!data || data.get('_csrf') !== s.csrf) return reject(403);
    if (s.expired()) return reject(410);
    if (s.download)
      return data.has('_download') ? download(s, finish) : reject(409);
    listener.timeout(request, 0);
    await apply(s, data, options, finish);
  } finally {
    s.busy = false;
  }
  return s.authorized(request.headers.get('cookie'))
    ? redirect(s)
    : resultPage(ctx, true);
}

function origin(url: URL, remote?: Tailnet) {
  return remote ? 'https://' + remote.host + ':' + url.port : url.origin;
}
export function validToolRequest(
  request: Request,
  local: URL,
  remote?: Tailnet
) {
  const url = new URL(request.url);
  const host = remote ? remote.host + ':' + local.port : local.host;
  if (url.host !== host || request.headers.get('host') !== host || url.search)
    return false;
  if (!remote) return url.origin === local.origin;
  return (
    request.headers.get('x-forwarded-proto') === 'https' &&
    request.headers.get('tailscale-user-login') === remote.login
  );
}
function route(
  ctx: Context,
  request: Request,
  listener: Bun.Server<undefined>
) {
  const { s } = ctx;
  const url = new URL(request.url);
  if (!validToolRequest(request, listener.url, ctx.remote)) return reject(403);
  if (s.expired()) return reject(410);
  if (!s.claimed && url.pathname === s.entry && request.method === 'GET')
    return claim(ctx);
  const canSubmit = ctx.remote && s.claimed && request.method === 'POST';
  if (!canSubmit && !s.authorized(request.headers.get('cookie')))
    return reject(404);
  return authorized(ctx, request, listener);
}

function authorized(
  ctx: Context,
  request: Request,
  listener: Bun.Server<undefined>
) {
  const { s, finish } = ctx;
  const path = new URL(request.url).pathname;
  if (s.download && path === s.path + '/bundle' && request.method === 'GET') {
    return download(s, finish);
  }
  if (path !== s.path) return reject(404);
  if (request.method === 'POST') return submit(ctx, request, listener);
  if (request.method !== 'GET') return reject(405);
  return resultPage(ctx);
}

export function startSetup(options: Options, remote?: Tailnet) {
  const s = session(options.ttl, options.now);
  const finished = Promise.withResolvers<number>();
  function close(code: number) {
    clearTimeout(timer);
    void server.stop(false).then(() => finished.resolve(code));
  }
  function finish(code: number, delay: number) {
    s.outcome = code;
    clearTimeout(timer);
    timer = setTimeout(() => close(code), delay);
  }
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port ?? setupPort(),
    development: false,
    maxRequestBodySize: 2 * 1024 * 1024,
    error: () => reject(500),
    fetch(request, listener): Response | Promise<Response> {
      return route({ s, options, finish, remote }, request, listener);
    },
  });
  let timer = setTimeout(() => close(1), s.ttl);
  return {
    url: origin(server.url, remote) + s.entry,
    finished: finished.promise,
    close,
  };
}

export async function serveSetup(options: Options) {
  const remote = await toolRemote();
  const app = startSetup(options, remote);
  if (!remote) return reportSetup(app.url, app.finished);
  try {
    const proxy = await serveTailnet(new URL(app.url).port);
    try {
      const check = await fetch(new URL('/', app.url), {
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (check.status !== 404)
        throw new SetupError(
          'Check the Tailscale HTTPS identity on this device.'
        );
      await reportSetup(
        app.url,
        Promise.race([app.finished, proxy.exited.then(() => 1)])
      );
    } finally {
      await proxy.stop();
    }
  } finally {
    app.close(1);
  }
}

function download(s: Session, finish: Finish) {
  if (!s.download) return reject(404);
  const file = s.download;
  s.download = undefined;
  finish(0, 500);
  return new Response(file, {
    headers: {
      ...headers,
      'Content-Disposition': 'attachment; filename="app-release.aab"',
      'Content-Type': 'application/octet-stream',
    },
  });
}

function validatePost(request: Request, expected: string) {
  if (request.headers.get('origin') !== expected) return reject(403);
  if (
    !/^multipart\/form-data;/i.test(request.headers.get('content-type') ?? '')
  )
    return reject(415);
  return;
}

function acceptsSubmission(s: Session) {
  return s.outcome === undefined || !!s.download;
}
