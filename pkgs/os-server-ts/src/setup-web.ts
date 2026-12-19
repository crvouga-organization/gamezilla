// @io-wall-ok network timers

import { renderToolDocument } from '@pkgs/ui-tools-server-ts/setup';
import { reportSetup, setupPort } from './setup-command';
import { session, token } from './setup-session';
import { type Page, SetupError, type Tool } from './tool-form';
import { serveTailnet, type Tailnet, toolRemote } from './tool-tailnet';

type Options = Tool & {
  port?: number;
  ttl?: number;
  expiryCode?: 0 | 1;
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

function document(request: Parameters<typeof renderToolDocument>[0]) {
  return new Response(renderToolDocument(request), {
    headers: {
      ...headers,
      'Content-Type': 'text/html; charset=utf-8',
      ...(request.session?.livePath && {
        'Content-Security-Policy':
          headers['Content-Security-Policy'] + "; frame-src 'self'",
      }),
    },
  });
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
  if (s.busy && !direct) return progress(s, options.title);
  const result = {
    title: options.title,
    message: s.message,
    repeated: s.repeated,
  };
  if (s.outcome === undefined)
    return document({
      ...result,
      session: {
        csrf: s.csrf,
        resumable: options.active,
        ...(options.liveStatus && { livePath: s.path + '/status' }),
      },
      operation: options.view(),
    });
  if (s.download)
    return document({
      ...result,
      operation: direct
        ? { task: 'download', via: 'submit', csrf: s.csrf }
        : { task: 'download', via: 'session', path: s.path },
    });
  finish(s.outcome, 250);
  return document(result);
}

function outcome(result: Page) {
  if (result.failed) return 'failed';
  if (!result.done) return 'continue';
  return result.download ? 'download' : 'done';
}
async function apply(ctx: Context, data: FormData) {
  const { s, options, finish } = ctx;
  s.csrf = token();
  if (data.has('_cancel')) {
    s.message = {
      task: 'notice',
      message: 'Cancelled. No further actions will run.',
    };
    finish(2, 5000);
    return;
  }
  try {
    const result = await options.submit(data);
    s.message = {
      task: 'outcome',
      state: outcome(result),
      content: result.content,
      warnings: result.warnings ?? [],
    };
    s.download = result.download;
    if (result.done) finish(result.failed ? 1 : 0, s.download ? 120000 : 5000);
  } catch (error) {
    const detail =
      error instanceof SetupError
        ? error.message
        : 'Operation failed. Check access, installed tools and existing changes before retrying.';
    s.message = {
      task: 'problem',
      message:
        'Could not finish this step. ' +
        detail +
        (data.has('pem') ? ' Select your .p8 file again before retrying.' : ''),
    };
  }
}

function progress(s: Session, title: string) {
  const res = document({
    title,
    message: {
      task: 'working',
      message: typeof s.message === 'string' ? s.message : '',
      path: s.path,
    },
  });
  res.headers.set('Refresh', '1; url=' + s.path);
  return res;
}

type Context = {
  remote: Tailnet | undefined;
  s: Session;
  options: Options;
  finish: Finish;
};

function activity(data: FormData) {
  if (data.has('_menu')) return 'Saving progress on this host.';
  if (data.has('pem'))
    return 'Checking your team key, account holder and apps with Apple.';
  if (data.has('verified'))
    return 'Registering the bundle ID and checking App Store Connect.';
  if (data.has('save'))
    return 'Applying configuration. Check the result before submitting again.';
  if (data.has('github')) return 'Checking access and repository settings.';
  return 'Your request was received and is running.';
}

async function submit(
  ctx: Context,
  request: Request,
  listener: Bun.Server<undefined>
) {
  const { s, finish } = ctx;
  const invalid = validatePost(request, origin(listener.url, ctx.remote));
  if (invalid) return invalid;
  const data = await request.formData().catch(() => null);
  if (!data)
    return reject(
      400,
      'Could not read the form. Check file sizes and try again.'
    );
  if (s.expired()) return reject(410);
  if (!acceptsSubmission(s)) return duplicate(ctx, request);
  if (data.get('_csrf') !== s.csrf) return staleForm(ctx, request);
  if (s.download)
    return data.has('_download') ? download(s, finish) : reject(409);
  listener.timeout(request, 0);
  return run(ctx, request, data);
}

async function run(ctx: Context, request: Request, data: FormData) {
  const { s } = ctx;
  const first = !s.claimed;
  s.claimed = true;
  s.busy = true;
  s.repeated = false;
  s.message = activity(data);
  const running = apply(ctx, data).finally(() => {
    s.busy = false;
  });
  const cookie = request.headers.get('cookie');
  const redirectable =
    s.authorized(cookie) ||
    (first && cookie?.split(/;\s*/).includes('setup=probe'));
  if (redirectable) await Promise.race([running, Bun.sleep(300)]);
  else await running;
  if (first) return firstResponse(ctx, request);
  return redirectable ? redirect(s) : resultPage(ctx, true);
}

function duplicate({ s }: Context, request: Request) {
  if (s.authorized(request.headers.get('cookie'))) return redirect(s);
  return reject(
    409,
    s.busy
      ? 'Already in progress. Wait for the original tab to finish. This submission did not run again.'
      : 'This operation has finished. No action was repeated.'
  );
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

async function livePanel(read: () => Promise<string>) {
  const text = await read().catch(
    () => 'CHECK FAILED — Could not reach the site. Check your connection.'
  );
  return new Response(text, {
    headers: {
      ...headers,
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'self'",
      Refresh: '30',
    },
  });
}
function setupResource(ctx: Context, path: string) {
  const { s, finish } = ctx;
  if (s.download && path === s.path + '/bundle') {
    return download(s, finish);
  }
  if (
    path === s.path + '/status' &&
    ctx.options.liveStatus &&
    s.outcome === undefined
  )
    return livePanel(ctx.options.liveStatus);
  return undefined;
}

function authorized(
  ctx: Context,
  request: Request,
  listener: Bun.Server<undefined>
) {
  const { s } = ctx;
  const path = new URL(request.url).pathname;
  if (request.method === 'GET') {
    const resource = setupResource(ctx, path);
    if (resource) return resource;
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
  const ctx: Context = { s, options, finish, remote };
  let handle = route;
  let pending: { options: Options; handler: typeof route } | undefined;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port ?? setupPort(),
    development: false,
    maxRequestBodySize: 2 * 1024 * 1024,
    error: () => reject(500),
    fetch(request, listener): Response | Promise<Response> {
      if (
        pending &&
        !s.busy &&
        !ctx.options.active &&
        s.outcome === undefined
      ) {
        ctx.options = pending.options;
        handle = pending.handler;
        pending = undefined;
      }
      return handle(ctx, request, listener);
    },
  });
  let timer = setTimeout(() => close(options.expiryCode ?? 1), s.ttl);
  return {
    url: origin(server.url, remote) + s.entry,
    finished: finished.promise,
    reload(next: Options, handler = route) {
      pending = { options: next, handler };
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
  if (remote)
    return setSessionCookie(
      s,
      document({
        title: ctx.options.title,
        message: ctx.options.view(),
        session: {
          csrf: s.csrf,
          action: s.path,
        },
      }),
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
  if (remote && s.authorized(request.headers.get('cookie'))) {
    s.repeated = true;
    return redirect(s);
  }
  return reject(
    403,
    'This form is out of date. No action was repeated. Continue in the tab where you selected a tool, or relaunch Localhost for a new session.'
  );
}
