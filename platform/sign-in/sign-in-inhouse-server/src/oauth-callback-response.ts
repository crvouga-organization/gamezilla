import { renderAuthorizationReturn } from '@platform/ui-tools-server/documents';
export function oauthCallbackResponse(
  target: URL,
  requestUrl: string
): Response {
  if (
    target.origin === new URL(requestUrl).origin ||
    (target.protocol !== 'http:' && target.protocol !== 'https:')
  ) {
    return new Response(null, {
      status: 302,
      headers: {
        location: target.href,
        'cache-control': 'no-store',
        'referrer-policy': 'no-referrer',
      },
    });
  }
  return new Response(renderAuthorizationReturn(target), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      refresh: `0;url=${target.href}`,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
