import type { LinkPolicy } from '@platform/device-capacitor-client/wall-capacitor';
import {
  isMobileLinkPath,
  isNamedPlayLinkPath,
} from '@product/app-shell-client/mobile-link-path';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';

export function localLink(
  href: string,
  origin: string,
  allowRecovery = false
): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.username || url.password) return null;
  const route = url.pathname;
  if (route === '/sso-callback' || isMobileLinkPath(route))
    return route + url.search + url.hash;
  // Only an incoming, literal play link can reach the unavailable-game screen.
  if (
    allowRecovery &&
    isNamedPlayLinkPath(route) &&
    href.split(/[?#]/, 1)[0] === origin + route
  )
    return route;
  return null;
}

export function mobileLinkPolicy(): LinkPolicy {
  const origin = webOrigin();
  return {
    callbackUrl: origin + '/sso-callback',
    route: (href, options) => localLink(href, origin, options?.allowRecovery),
  };
}
