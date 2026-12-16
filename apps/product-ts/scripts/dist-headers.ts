import { createHash } from 'node:crypto';
import { SSO_CALLBACK_COOP, SSO_CALLBACK_PATH } from '../src/document-policy';

export const SQLITE_WEB_COOP = 'same-origin';
export const SQLITE_WEB_COEP = 'require-corp';

export const DOCUMENT_CACHE_CONTROL = 'no-store';

export const HASHED_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const HASHED_ASSET_DIRECTORY = 'assets';

const noStoreFiles = new Set(['_headers', 'sw.js', 'offline-play.js']);
const noStoreDirectories = new Set(['mobile-update']);

function isDocument(path: string): boolean {
  return path.endsWith('.html');
}

function topDirectory(path: string): string | undefined {
  const slash = path.indexOf('/');
  return slash === -1 ? undefined : path.slice(0, slash);
}

function revalidatedPaths(
  files: readonly string[],
  documentDirectories: ReadonlySet<string>
): readonly string[] {
  const paths = files.flatMap((file) => {
    if (isDocument(file) || noStoreFiles.has(file)) return [];
    const top = topDirectory(file);
    if (top === undefined) return [`/${file}`];
    if (top === HASHED_ASSET_DIRECTORY || noStoreDirectories.has(top))
      return [];
    return [documentDirectories.has(top) ? `/${file}` : `/${top}/*`];
  });
  return [...new Set(paths)].sort();
}

export type DistHeadersOptions = {
  readonly indexHtml?: string | undefined;
  readonly unregisterHtml?: string | undefined;
  readonly apiOrigin?: string | undefined;
};

export function inlineScriptHashes(html: string): readonly string[] {
  const seen = new Set<string>();
  for (const match of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
  )) {
    if (/\bsrc\s*=/.test(match[1] ?? '')) continue;
    const hash = `'sha256-${createHash('sha256')
      .update(match[2] ?? '')
      .digest('base64')}'`;
    seen.add(hash);
  }
  return [...seen];
}

export function contentSecurityPolicy(options?: {
  readonly html?: string | undefined;
  readonly apiOrigin?: string | undefined;
}): string {
  const hashes = options?.html ? inlineScriptHashes(options.html) : [];
  const api = options?.apiOrigin ? new URL(options.apiOrigin).origin : null;
  const ws = api
    ? api.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:')
    : null;
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    ['script-src', "'self'", "'wasm-unsafe-eval'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    ['img-src', "'self'", 'data:', 'blob:', ...(api ? [api] : [])].join(' '),
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "media-src 'self' blob: data:",
    ['connect-src', "'self'", ...(api && ws ? [api, ws] : [])].join(' '),
  ].join('; ');
}

function collectDistPaths(files: readonly string[]): {
  readonly hasHashedAssets: boolean;
  readonly detached: readonly string[];
} {
  const documentDirectories = new Set(
    files.filter(isDocument).flatMap((file) => topDirectory(file) ?? [])
  );
  const hasHashedAssets =
    files.some((file) => topDirectory(file) === HASHED_ASSET_DIRECTORY) &&
    !documentDirectories.has(HASHED_ASSET_DIRECTORY);
  const detached = revalidatedPaths(files, documentDirectories);
  return {
    hasHashedAssets,
    detached,
  };
}

function optionalSections(args: {
  readonly files: readonly string[];
  readonly options: DistHeadersOptions;
  readonly hasHashedAssets: boolean;
}): readonly string[] {
  const unregisterCsp =
    args.files.includes('unregister.html') &&
    args.options.unregisterHtml !== undefined
      ? contentSecurityPolicy({
          html: args.options.unregisterHtml,
          apiOrigin: args.options.apiOrigin,
        })
      : null;
  return [
    ...(unregisterCsp !== null
      ? [
          '/unregister.html',
          '\t! Content-Security-Policy',
          `\tContent-Security-Policy: ${unregisterCsp}`,
          '',
        ]
      : []),
    ...(args.files.includes('.well-known/apple-app-site-association')
      ? [
          '/.well-known/apple-app-site-association',
          '\tContent-Type: application/json',
          '',
        ]
      : []),
    SSO_CALLBACK_PATH,
    `\tCross-Origin-Opener-Policy: ${SSO_CALLBACK_COOP}`,
    '',
    ...(args.hasHashedAssets
      ? [
          `/${HASHED_ASSET_DIRECTORY}/*`,
          '\t! Cache-Control',
          `\tCache-Control: ${HASHED_ASSET_CACHE_CONTROL}`,
          '',
        ]
      : []),
  ];
}

export function distHeadersFile(
  files: readonly string[],
  options: DistHeadersOptions = {}
): string {
  const { hasHashedAssets, detached } = collectDistPaths(files);
  const rootCsp = contentSecurityPolicy({
    html: options.indexHtml,
    apiOrigin: options.apiOrigin,
  });
  return [
    '/*',
    `\tCross-Origin-Opener-Policy: ${SQLITE_WEB_COOP}`,
    `\tCross-Origin-Embedder-Policy: ${SQLITE_WEB_COEP}`,
    `\tContent-Security-Policy: ${rootCsp}`,
    '\tX-Content-Type-Options: nosniff',
    '\tX-Frame-Options: DENY',
    '\tReferrer-Policy: strict-origin-when-cross-origin',
    '\tStrict-Transport-Security: max-age=31536000; includeSubDomains',
    '\tPermissions-Policy: camera=(), microphone=(), geolocation=()',
    `\tCache-Control: ${DOCUMENT_CACHE_CONTROL}`,
    '',
    ...optionalSections({ files, options, hasHashedAssets }),
    ...detached.flatMap((path) => [path, '\t! Cache-Control', '']),
  ].join('\n');
}
