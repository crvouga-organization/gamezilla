import { sha256 } from './cloudflare-wire.ts';

function hasControls(html: string, layout: string) {
  const start = '<template id="fresh-landing-' + layout + '">';
  const body = html.split(start)[1]?.split('</template>')[0];
  return body && /<button\b/.test(body) && /<nav\b/.test(body);
}

export function openingStatus(bytes: Uint8Array, expected: string) {
  const html = new TextDecoder().decode(bytes);
  if (
    hasControls(html, 'compact') &&
    hasControls(html, 'wide') &&
    /<script\b[^>]*type="module"[^>]*src="[^"]+"/.test(html)
  )
    return 'healthy';
  return sha256(bytes) === expected ? 'broken' : 'unattributed';
}
