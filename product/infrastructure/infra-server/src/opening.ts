import { sha256 } from './cloudflare-wire.ts';

function hasControls(html: string, layout: string) {
  const start = '<template id="fresh-landing-' + layout + '">';
  const body = html.split(start)[1]?.split('</template>')[0];
  return body && /<button\b/.test(body) && /<nav\b/.test(body);
}

export function missingOpeningParts(bytes: Uint8Array): string[] {
  const html = new TextDecoder().decode(bytes);
  const missing = ['compact', 'wide'].filter(
    (layout) => !hasControls(html, layout)
  );
  if (!/<script\b[^>]*type="module"[^>]*src="[^"]+"/.test(html))
    missing.push('module');
  return missing;
}

export function openingStatus(bytes: Uint8Array, expected: string) {
  if (!missingOpeningParts(bytes).length) return 'healthy';
  return sha256(bytes) === expected ? 'broken' : 'unattributed';
}
