// @io-wall-ok environment random
import type { ProductHostName } from './ports';

export type HarnessMode = 'fast' | 'real' | 'stack';

export type OpenHarnessOptions = {
  readonly mode?: HarnessMode;
  readonly snapshot?: string;
  readonly seed?: number;
};

export function resolveHarnessMode(
  options?: OpenHarnessOptions,
  env: NodeJS.ProcessEnv = process.env
): HarnessMode {
  if (options?.mode === 'fast') return 'fast';
  const requested = env['HARNESS_MODE']?.trim();
  const mode = requested === 'max' ? 'real' : requested;
  if (options?.mode !== undefined && options.mode !== mode)
    throw new Error(
      'Live harness modes require the test:stack or test:max launcher'
    );
  if (mode === 'stack') {
    if (!env['LOCALHOST_STACK_MANIFEST']?.trim())
      throw new Error('Use test:stack to supply LOCALHOST_STACK_MANIFEST');
    return mode;
  }
  if (mode === 'real') {
    if (!env['HARNESS_PRELOAD']?.trim())
      throw new Error('Use test:max to supply HARNESS_PRELOAD');
    return mode;
  }
  return 'fast';
}

export function harnessSeed(mode: HarnessMode, seed?: number): number {
  if (seed !== undefined) return seed;
  if (mode !== 'stack') return 1;
  const [value = 1] = crypto.getRandomValues(new Uint32Array(1));
  return value >>> 1;
}

export function harnessHost(mode: HarnessMode): ProductHostName {
  return isLiveBrowserMode(mode) ? 'bun-webview' : 'in-process';
}

export function isLiveBrowserMode(mode: HarnessMode): boolean {
  return mode === 'real' || mode === 'stack';
}

export function webviewOrigins(env: NodeJS.ProcessEnv = process.env) {
  return {
    webOrigin: env['HARNESS_WEB_ORIGIN'] ?? 'http://127.0.0.1:8081',
    apiOrigin: env['VITE_API_URL'] ?? 'http://127.0.0.1:8787',
  };
}

type ApiOrigin = { readonly url: string; previous: string | undefined };
const activeOrigins: ApiOrigin[] = [];

export function installHarnessApiOrigin(url: string): () => void {
  const origin = { url, previous: process.env['VITE_API_URL'] };
  activeOrigins.push(origin);
  process.env['VITE_API_URL'] = url;
  return () => {
    const index = activeOrigins.indexOf(origin);
    if (index < 0) return;
    activeOrigins.splice(index, 1);
    const successor = activeOrigins[index];
    if (successor) {
      if (successor.previous === url) successor.previous = origin.previous;
      return;
    }
    if (process.env['VITE_API_URL'] !== url) return;
    if (origin.previous === undefined) delete process.env['VITE_API_URL'];
    else process.env['VITE_API_URL'] = origin.previous;
  };
}
