// @io-wall-ok network timers

import {
  renderToolDocument,
  type ToolDocument,
} from '@pkgs/ui-tools-server-ts/setup';
import { reportSetup, setupPort } from './setup-command';
import { session, token } from './setup-session';
import { SetupError, type Tool } from './tool-form';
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

function document(
  title: string,
  message: ToolDocument,
  session?: { csrf: string; action?: string },
  operation?: ToolDocument
) {
  return new Response(
    renderToolDocument({ title, message, session, operation }),
    { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

function reject(
  status: number,
  message = 'This Tools session is unavailable. Start Localhost again and open the new Tools link.'
) {
  return new Response(message, {
    status,
    headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
type Session = ReturnType<typeof session>;
const redirect = (s: Session) =>
  new Response(null, {
    status: 303,
    headers: { ...headers, Location: s.path },
  });
type Finish = (code: number, delay: number) => void;

function setSessionCookie(s: Session, res: Response, secure: boolean) {
  res.headers.set(
    'Set-Cookie',
    (s.claimed ? s.cookie : 'setup=probe') +
      '; HttpOnly; SameSite=Lax; Path=' +
      s.path +
      '; Max-Age=' +
      Math.ceil(s.ttl / 1000) +
      (secure ? '; Secure' : '')
  );
  return res;
}

function resultPage({ s, options, finish }: Context, direct = false) {
  if (s.busy && !direct) return reject(409);
  if (s.outcome === undefined)
    return document(options.title, s.message, { csrf: s.csrf }, options.view());
  if (s.download)
    return document(
      options.title,
      s.message,
      undefined,
      direct
        ? { task: 'download', via: 'submit', csrf: s.csrf }
        : { task: 'download', via: 'session', path: s.path }
    );
  finish(s.outcome, 250);
  return document(options.title, s.message);
}

async function apply(ctx: Context, data: FormData) {
  if (ctx.refresh()) return;
  const { s, options, finish } = ctx;
  s.csrf = token();
  if (data.has('_cancel')) {
    s.message = 'Cancelled. No further actions will run.';
    finish(2, 5000);
    return;
  }
  try {
    const result = await options.submit(data);
    s.message = result.content;
    s.download = result.download;
    if (result.done) finish(result.failed ? 1 : 0, s.download ? 120000 : 5000);
  } catch (error) {
    const detail =
      error instanceof SetupError
        ? error.message
        : 'Operation failed. Check access, installed tools and existing changes before retrying.';
    s.message = { task: 'problem', message: detail };
  }
}

type Context = {
  remote: Tailnet | undefined;
  s: Session;
  options: Options;
  finish: Finish;
  refresh: () => boolean;
};
async function submit(
  ctx: Context,
  request: Request,
  listener: Bun.Server<undefined>
) {
  const { s, finish } = ctx;
  if (!acceptsSubmission(s)) return reject(409);
  const invalid = validatePost(request, origin(listener.url, ctx.remote));
  if (invalid) return invalid;
  s.busy = true;
  try {
    const data = await request.formData().catch(() => null);
    if (!data)
      return reject(
        400,
        'Could not read the form. Check file sizes and try again.'
      );
    if (data.get('_csrf') !== s.csrf) return staleForm(ctx, request);
    if (s.expired()) return reject(410);
    if (s.download)
      return data.has('_download') ? download(s, finish) : reject(409);
    const first = !s.claimed;
    s.claimed = true;
    listener.timeout(request, 0);
    await apply(ctx, data);
    if (first) return firstResponse(ctx, request);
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
  if (!validToolRequest(request, listener.url, ctx.remote))
    return reject(
      403,
      'Use the exact Localhost link and the Tailscale account that owns this machine.'
    );
  if (s.expired()) return reject(410);
  if (url.pathname === s.entry && request.method === 'GET')
    return openLink(ctx);
  const canSubmit = ctx.remote && request.method === 'POST';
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
  if (!s.busy) ctx.refresh();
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
  const ctx: Context = {
    s,
    options,
    finish,
    remote,
    refresh() {
      if (!pending || s.outcome !== undefined) return false;
      ctx.options = pending;
      pending = undefined;
      s.csrf = token();
      s.message = {
        task: 'notice',
        message:
          'Tools updated. Choose a tool again. Previous inputs were cleared.',
      };
      return true;
    },
  };
  let handle = route;
  let pending: Options | undefined;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port ?? setupPort(),
    development: false,
    maxRequestBodySize: 2 * 1024 * 1024,
    error: () => reject(500),
    fetch(request, listener): Response | Promise<Response> {
      return handle(ctx, request, listener);
    },
  });
  let timer = setTimeout(() => close(1), s.ttl);
  return {
    url: origin(server.url, remote) + s.entry,
    finished: finished.promise,
    reload(next: Options, handler = route) {
      pending = next;
      handle = handler;
    },
    close,
  };
}

declare global {
  var reloadWorkspaceTools: ReturnType<typeof startSetup>['reload'] | undefined;
}

export async function serveSetup(options: Options, hot = false) {
  if (hot && globalThis.reloadWorkspaceTools) {
    globalThis.reloadWorkspaceTools(options, route);
    return false;
  }
  const remote = await toolRemote();
  const app = startSetup(options, remote);
  if (hot) globalThis.reloadWorkspaceTools = app.reload;
  try {
    await publish(app, remote);
    return true;
  } finally {
    if (hot) globalThis.reloadWorkspaceTools = undefined;
  }
}

async function publish(app: ReturnType<typeof startSetup>, remote?: Tailnet) {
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
  if (request.headers.get('origin') !== expected)
    return reject(
      403,
      'The browser did not send the expected origin. Open the Tools link directly in a new tab and submit from there.'
    );
  if (
    !/^multipart\/form-data;/i.test(request.headers.get('content-type') ?? '')
  )
    return reject(415);
  return;
}

function acceptsSubmission(s: Session) {
  return !s.busy && (s.outcome === undefined || !!s.download);
}

function openLink(ctx: Context) {
  const { s, remote } = ctx;
  if (s.claimed || s.busy) return reject(404);
  ctx.refresh();
  if (remote)
    return setSessionCookie(
      s,
      document(
        ctx.options.title,
        '',
        { csrf: s.csrf, action: s.path },
        ctx.options.view()
      ),
      true
    );
  s.claimed = true;
  return setSessionCookie(s, redirect(s), false);
}

function firstResponse(ctx: Context, request: Request) {
  const cookies = request.headers.get('cookie')?.split(/;\s*/);
  const response = cookies?.includes('setup=probe')
    ? redirect(ctx.s)
    : resultPage(ctx, true);
  return setSessionCookie(ctx.s, response, true);
}

function staleForm({ s, remote }: Context, request: Request) {
  if (remote && s.authorized(request.headers.get('cookie'))) return redirect(s);
  return reject(
    403,
    'This form is out of date. No action was repeated. Continue in the tab where you selected a tool, or relaunch Localhost for a new session.'
  );
}
