import { createHash } from 'node:crypto';
import { RELEASE_ANSWERS_DIRECTORY } from '@platform/sync-engine-results-shared/released-answer-files';
import { RELEASE_RECORDINGS_DIRECTORY } from '@platform/tts-shared/recording-files';
import { RELEASE_SIGNAL_FILE } from '@product/app-shell-vite-server/release-signal';
import {
  apiHost,
  websiteHosts,
} from '@product/product-identity-shared/brand-hosts';
import { SSO_CALLBACK_COOP, SSO_CALLBACK_PATH } from '../src/document-policy';

export const SQLITE_WEB_COOP = 'same-origin';
export const SQLITE_WEB_COEP = 'require-corp';

export const DOCUMENT_CACHE_CONTROL = 'no-store';

export const HASHED_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const HASHED_ASSET_DIRECTORY = 'assets';

const DB_HOST_WORKER = 'sql-workers/db-host-shared-worker.js';
const DB_HOST_WORKER_CACHE_CONTROL = 'public, max-age=86400';

const HASHED_PROGRAM_DIRECTORY = 'sql-workers/programs/';

const noStoreFiles = new Set([
  '_headers',
  'artifact-provenance.json',
  'sw.js',
  'offline-play.js',
  RELEASE_SIGNAL_FILE,
]);
const noStoreDirectories = new Set(['mobile-update']);
const directoriesForInstalledApps = [
  RELEASE_RECORDINGS_DIRECTORY,
  RELEASE_ANSWERS_DIRECTORY,
];
const ownRuleDirectories = new Set([
  HASHED_ASSET_DIRECTORY,
  ...directoriesForInstalledApps,
]);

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
    if (file === DB_HOST_WORKER || file.startsWith(HASHED_PROGRAM_DIRECTORY))
      return [];
    const top = topDirectory(file);
    if (top === undefined) return [`/${file}`];
    if (ownRuleDirectories.has(top) || noStoreDirectories.has(top)) return [];
    return [documentDirectories.has(top) ? `/${file}` : `/${top}/*`];
  });
  return [...new Set(paths)].sort();
}

export type DistHeadersOptions = {
  readonly indexHtml?: string | undefined;
  readonly unregisterHtml?: string | undefined;
  readonly apiOrigin?: string | undefined;
};

function isTagBoundary(char: string | undefined): boolean {
  return char === undefined || char === '>' || char === '/' || /\s/.test(char);
}

function findScriptClose(
  lower: string,
  from: number
): { readonly closeStart: number; readonly closeEnd: number } | null {
  let cursor = from;
  for (let step = 0; step < lower.length; step += 1) {
    if (cursor >= lower.length) return null;
    const closeStart = lower.indexOf('</script', cursor);
    if (closeStart === -1) return null;
    const afterName = lower[closeStart + 8];
    if (
      afterName === '>' ||
      (afterName !== undefined && /\s/.test(afterName))
    ) {
      const closeEnd = lower.indexOf('>', closeStart + 8);
      return closeEnd === -1 ? null : { closeStart, closeEnd };
    }
    cursor = closeStart + 8;
  }
  return null;
}

function nextScriptBlock(
  html: string,
  lower: string,
  from: number
): {
  readonly attrs: string;
  readonly body: string;
  readonly nextIndex: number;
} | null {
  let cursor = from;
  for (let step = 0; step < lower.length; step += 1) {
    if (cursor >= lower.length) return null;
    const start = lower.indexOf('<script', cursor);
    if (start === -1) return null;
    if (!isTagBoundary(lower[start + 7])) {
      cursor = start + 7;
      continue;
    }
    const openEnd = lower.indexOf('>', start + 7);
    if (openEnd === -1) return null;
    const close = findScriptClose(lower, openEnd + 1);
    if (close === null) return null;
    return {
      attrs: html.slice(start + 7, openEnd),
      body: html.slice(openEnd + 1, close.closeStart),
      nextIndex: close.closeEnd + 1,
    };
  }
  return null;
}

export function inlineScriptHashes(html: string): readonly string[] {
  const seen = new Set<string>();
  const lower = html.toLowerCase();
  let cursor = 0;
  for (let step = 0; step < html.length; step += 1) {
    const block = nextScriptBlock(html, lower, cursor);
    if (block === null) break;
    cursor = block.nextIndex;
    if (/\bsrc\s*=/.test(block.attrs)) continue;
    const hash = `'sha256-${createHash('sha256')
      .update(block.body)
      .digest('base64')}'`;
    seen.add(hash);
  }
  return [...seen];
}

function liveLinkOrigins(api: string): readonly string[] {
  const website = new URL(api).hostname === apiHost() ? websiteHosts() : [];
  return [
    api.replace(/^https:/, 'wss:').replace(/^http:/, 'ws:'),
    ...website.map((host) => `wss://${host}`),
  ];
}

export function contentSecurityPolicy(options?: {
  readonly html?: string | undefined;
  readonly apiOrigin?: string | undefined;
}): string {
  const hashes = options?.html ? inlineScriptHashes(options.html) : [];
  const api = options?.apiOrigin ? new URL(options.apiOrigin).origin : null;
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
    [
      'connect-src',
      "'self'",
      ...(api ? [api, ...liveLinkOrigins(api)] : []),
    ].join(' '),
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

function releaseSignalSection(files: readonly string[]): readonly string[] {
  return files.includes(RELEASE_SIGNAL_FILE)
    ? [
        `/${RELEASE_SIGNAL_FILE}`,
        '\tAccess-Control-Allow-Origin: *',
        '\tCross-Origin-Resource-Policy: cross-origin',
        '',
      ]
    : [];
}

function installedAppSections(files: readonly string[]): readonly string[] {
  return directoriesForInstalledApps
    .filter((directory) =>
      files.some((file) => topDirectory(file) === directory)
    )
    .flatMap((directory) => [
      `/${directory}/*`,
      '\t! Cache-Control',
      '\tAccess-Control-Allow-Origin: *',
      '\tCross-Origin-Resource-Policy: cross-origin',
      '',
    ]);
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
    ...(args.files.includes(DB_HOST_WORKER)
      ? [
          `/${DB_HOST_WORKER}`,
          '\t! Cache-Control',
          `\tCache-Control: ${DB_HOST_WORKER_CACHE_CONTROL}`,
          '',
        ]
      : []),
    ...(args.files.some((file) => file.startsWith(HASHED_PROGRAM_DIRECTORY))
      ? [
          `/${HASHED_PROGRAM_DIRECTORY}*`,
          '\t! Cache-Control',
          `\tCache-Control: ${HASHED_ASSET_CACHE_CONTROL}`,
          '',
        ]
      : []),
    ...(args.hasHashedAssets
      ? [
          `/${HASHED_ASSET_DIRECTORY}/*`,
          '\t! Cache-Control',
          `\tCache-Control: ${HASHED_ASSET_CACHE_CONTROL}`,
          '',
        ]
      : []),
    ...releaseSignalSection(args.files),
    ...installedAppSections(args.files),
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
