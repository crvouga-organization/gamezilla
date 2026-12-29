// @io-wall-ok build

import { assert } from '@platform/assert-shared/singleton';
import {
  DEFAULT_LOCAL_PREVIEW_API_ORIGIN,
  loopbackBrowserOrigin,
} from '@product/app-config-shared/local-preview-api-origin';
import {
  apiHost,
  websiteHosts,
} from '@product/product-identity-shared/brand-hosts';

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

function productionApiUrlTigerExceptionEnabled(): boolean {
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

export function serverUrlForPage(
  apiOrigin: string,
  pageOrigin: string | null
): string {
  if (pageOrigin === null || !URL.canParse(pageOrigin)) return apiOrigin;
  const page = new URL(pageOrigin);
  return page.protocol === 'https:' &&
    websiteHosts().includes(page.hostname) &&
    isProductionApiHostname(new URL(apiOrigin).hostname)
    ? page.origin
    : apiOrigin;
}

function pageOrigin(): string | null {
  return typeof location === 'undefined' ? null : location.origin;
}

export function getServerBaseUrl(): string {
  const raw = viteEnv().VITE_API_URL;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    const fallback = loopbackBrowserOrigin();
    assert.nonEmptyString(
      fallback,
      'VITE_API_URL is required outside a loopback browser preview; run `bun run dev` or set apps/client/.env.local'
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
  const url = serverUrlForPage(origin, pageOrigin());
  assert.nonEmptyString(url, 'the app needs the address of its server');
  return url;
}
