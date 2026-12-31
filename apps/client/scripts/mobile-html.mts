import { createHash } from 'node:crypto';
import { webOrigin } from '@product/product-identity-shared/brand-hosts';
import type { Plugin } from 'vite';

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

function inlineScriptHashes(html: string): readonly string[] {
  const seen = new Set<string>();
  const lower = html.toLowerCase();
  let cursor = 0;
  for (let step = 0; step < html.length; step += 1) {
    const block = nextScriptBlock(html, lower, cursor);
    if (block === null) break;
    cursor = block.nextIndex;
    if (/\bsrc\s*=/.test(block.attrs)) continue;
    const hash =
      "'sha256-" +
      createHash('sha256').update(block.body).digest('base64') +
      "'";
    seen.add(hash);
  }
  return [...seen];
}

export function mobileDocumentHtml(html: string, api: string): string {
  const hashes = inlineScriptHashes(html);
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'none'",
    ['script-src', "'self'", "'wasm-unsafe-eval'", ...hashes].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: " + api,
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "media-src 'self' blob: data:",
    [
      'connect-src',
      "'self'",
      api,
      api.replace(/^https:/, 'wss:'),
      webOrigin(),
    ].join(' '),
  ].join('; ');
  return html.replace(
    '<head>',
    '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">'
  );
}

export function mobileHtml(api: string | undefined): Plugin {
  if (!api || new URL(api).protocol !== 'https:' || new URL(api).origin !== api)
    throw new Error('Mobile bundles require an HTTPS API origin');
  return {
    name: 'local-mobile-document',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return mobileDocumentHtml(html, api);
      },
    },
  };
}
