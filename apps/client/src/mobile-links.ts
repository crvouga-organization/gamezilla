import type { LinkPolicy } from '@platform/device-capacitor-client/wall-capacitor-navigation';
import { isMobileLinkPath } from '@product/app-shell-client/mobile-link-path';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';

export function localLink(href: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.username || url.password) return null;
  const route = url.pathname;
  if (route !== '/sso-callback' && !isMobileLinkPath(route)) return null;
  return route + url.search + url.hash;
}

export function mobileLinkPolicy(): LinkPolicy {
  const origin = webOrigin();
  return {
    callbackUrl: origin + '/sso-callback',
    route: (href) => localLink(href, origin),
  };
}
