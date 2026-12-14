// @io-wall-ok build
import { DEFAULT_LOCAL_PREVIEW_API_ORIGIN } from '@libs/app-config-shared-ts/local-preview-api-origin';
import { apiHost } from '@libs/product-identity-shared-ts/brand-hosts';
import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { loopbackBrowserOrigin } from './loopback-browser-origin';

type ViteEnv = {
  readonly DEV?: boolean;
  readonly VITE_API_URL?: string;
  readonly VITE_ALLOW_PRODUCTION_API_URL?: string;
};

function viteEnv(): ViteEnv {
  const env: ViteEnv = import.meta.env;
  return env;
}

function isProductionApiHostname(hostname: string): boolean {
  return hostname === apiHost();
}

export function productionApiUrlTigerExceptionEnabled(): boolean {
  return viteEnv().VITE_ALLOW_PRODUCTION_API_URL === '1';
}

function parseOrigin(raw: string): string {
  let origin = '';
  assert.notThrows(
    () => {
      origin = new URL(raw).origin;
    },
    'VITE_API_URL must be a valid absolute URL',
    { raw }
  );
  return origin;
}

function coerceDevBundleApiOrigin(origin: string): string {
  if (viteEnv().DEV !== true) return origin;
  if (productionApiUrlTigerExceptionEnabled()) return origin;
  if (!isProductionApiHostname(new URL(origin).hostname)) return origin;
  return DEFAULT_LOCAL_PREVIEW_API_ORIGIN;
}

export function getServerBaseUrl(): string {
  const raw = viteEnv().VITE_API_URL;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    const fallback = loopbackBrowserOrigin();
    assert.nonEmptyString(
      fallback,
      'VITE_API_URL is required outside a loopback browser preview; run `bun run dev` or set apps/product-client-ts/.env.local'
    );
    return fallback;
  }
  const origin = coerceDevBundleApiOrigin(parseOrigin(raw));
  assert.ok(
    viteEnv().DEV !== true ||
      productionApiUrlTigerExceptionEnabled() ||
      !isProductionApiHostname(new URL(origin).hostname),
    'Tiger invariant: development client must not use the production API',
    { origin }
  );
  return origin;
}
