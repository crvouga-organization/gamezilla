// @io-wall-ok network timers
import { reportSetup, setupPort } from './setup-command';
import { session, token } from './setup-session';
import { escape, type Page, SetupError, type Tool } from './tool-form';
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

const styles = `
  :root { color-scheme: light dark; font: 100%/1.5 system-ui, sans-serif; --error: light-dark(firebrick, salmon) }
  * { box-sizing: border-box }
  body { margin: auto; max-width: 44rem; padding: clamp(1rem, 4vw, 2rem); overflow-wrap: anywhere }
  h1, h2, h3, h4 { line-height: 1.2; margin: 1.25em 0 .5em }
  section ul { list-style: none; padding: 0; display: grid; gap: .5rem; grid-template-columns: 1fr }
  section button { width: 100%; margin: 0; padding: 1.1rem; text-align: start; background: Canvas; color: CanvasText }
  section button strong { font-size: 1.1rem }
  section button small { display: block; margin-top: .35rem; font-weight: 400 }
  section button:hover { border-color: LinkText; background: color-mix(in srgb, LinkText 7%, Canvas); text-decoration: none }
  h1 { letter-spacing: -.035em; margin-top: .5rem }
  h2 { font-size: 1.25rem }
  fieldset, section button, details { border: 1px solid color-mix(in srgb, CanvasText 25%, Canvas); border-radius: .65rem }
  fieldset, details { padding: .85rem }
  legend { font-weight: 650 }
  main > form + form { margin-top: 1rem; border-top: 1px solid GrayText; padding-top: .5rem }
  button[name=_cancel] { background: transparent; border-color: transparent; color: CanvasText }
  progress, input { accent-color: light-dark(royalblue, lightskyblue) }
  progress[value] { height: .5rem }
  small { font-size: .9rem }
  label, details, fieldset { display: block; margin-block: 1rem }
  fieldset { min-width: 0 }
  button, input, select, textarea { font: inherit; max-width: 100%; padding: .6rem; border: 1px solid GrayText; border-radius: .35rem }
  input:not([type=checkbox], [type=radio], [type=hidden]), select, textarea { display: block; width: 100%; margin-top: .25rem }
  input:is([type=checkbox], [type=radio]) { margin-inline: 0 .5rem }
  button, summary { cursor: pointer; font-weight: 600 }
  button { margin: .25rem .25rem .25rem 0; padding-inline: 1rem }
  button:not([name]) { color: white; background: midnightblue; border-color: lightslategray }
  button:hover, summary:hover { text-decoration: underline }
  :focus-visible { outline: 2px solid LinkText; outline-offset: 2px }
  :is(input, select, textarea):is(:user-invalid, :focus:invalid) { outline: 2px solid var(--error) }
  [role=alert], input:focus:invalid + small { color: var(--error); font-weight: bold }
  [role=alert], [role=status] { border-inline-start: .3rem solid; background: ButtonFace; padding: .85rem; margin-block: 1rem }
  [role=status] { border-color: LinkText; color: ButtonText }
  progress { display: block; width: 100%; margin-block: 1rem }
  dl { display: grid; grid-template-columns: minmax(6rem, 30%) 1fr; gap: .6rem; align-items: baseline }
  dt { font-weight: 600 }
  dd { margin: 0; min-width: 0 }
  code { -webkit-user-select: all; user-select: all; cursor: text; background: ButtonFace; color: ButtonText; padding: .15rem .35rem; border-radius: .25rem }
  label small { display: block; margin-block: .25rem }
  ol > li + li { margin-top: .4rem }
  pre { overflow: auto; padding: .75rem; background: ButtonFace; color: ButtonText }
  table { width: 100%; border-collapse: collapse; table-layout: fixed }
  th, td { padding: .5rem; text-align: start; vertical-align: top; border-bottom: 1px solid GrayText }
`;

function document(title: string, html: string, csrf: string, action = '') {
  const heading = escape(title);
  const form = `<form method="post" action="${escape(action)}" autocomplete="off" enctype="multipart/form-data"><input type="hidden" name="_csrf" value="${escape(csrf)}">`;
  const content = csrf
    ? `${form}${html}</form>${form}<button name="_cancel" value="yes">Cancel</button></form>`
    : html;
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${heading}</title><style>${styles}</style></head>
    <body><main><h1>${heading}</h1>${content}</main></body></html>`,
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
  if (s.busy && !direct) return progress(s, options.title);
  if (s.outcome === undefined)
    return document(
      options.title,
      s.message +
        options.view() +
        (options.active
          ? '<button name="_menu" value="yes" formnovalidate>Save and return to Tools</button>'
          : ''),
      s.csrf
    );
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

async function apply(ctx: Context, data: FormData) {
  const { s, options, finish } = ctx;
  s.csrf = token();
  if (data.has('_cancel')) {
    s.message = '<p role="status">Cancelled. No further actions will run.</p>';
    finish(2, 5000);
    return;
  }
  try {
    const result = await options.submit(data);
    s.message = outcome(result) + result.html;
    s.download = result.download;
    if (result.done) finish(result.failed ? 1 : 0, s.download ? 120000 : 5000);
  } catch (error) {
    const detail =
      error instanceof SetupError
        ? error.message
        : 'Operation failed. Check access, installed tools and existing changes before retrying.';
    s.message =
      '<article role="alert"><strong>Could not finish this step.</strong> ' +
      escape(detail) +
      (data.has('pem') ? ' Select your .p8 file again before retrying.' : '') +
      '</article>';
  }
}

function outcome(result: Page) {
  if (result.failed)
    return '<p role="alert"><strong>Action required.</strong> Review the result below before retrying.</p>';
  if (result.done)
    return (
      '<p role="status"><strong>Completed.</strong> ' +
      (result.download
        ? 'Your download is ready.'
        : 'This session has ended.') +
      '</p>'
    );
  return '';
}

function progress(s: Session, title: string) {
  const res = document(
    title,
    '<section role="status"><strong>In progress</strong><progress aria-label="Working"></progress>' +
      s.message +
      ' This page updates automatically. Please wait.</section><a href="' +
      s.path +
      '">Check status</a>',
    ''
  );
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
  let timer = setTimeout(() => close(1), s.ttl);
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
      document(ctx.options.title, ctx.options.view(), s.csrf, s.path),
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
    if (!s.message.includes('No action was repeated.'))
      s.message =
        '<p role="status">This form was already submitted or changed. No action was repeated. The latest result is below.</p>' +
        s.message;
    return redirect(s);
  }
  return reject(
    403,
    'This form is out of date. No action was repeated. Continue in the tab where you selected a tool, or relaunch Localhost for a new session.'
  );
}
