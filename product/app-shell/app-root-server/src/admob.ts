import { verify } from 'node:crypto';
import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import { mobileSeller } from '@libs/app-root-shared-ts/reward-sellers';

function parseKeys(data: unknown) {
  const keys = new Map<string, string>();
  if (
    data &&
    typeof data === 'object' &&
    'keys' in data &&
    Array.isArray(data.keys)
  )
    for (const item of data.keys) {
      if (isKey(item)) keys.set(String(item.keyId), item.pem);
    }
  if (!keys.size) throw new Error('Empty AdMob keys');

  return keys;
}
function isKey(item: unknown): item is { keyId: number; pem: string } {
  return (
    !!item &&
    typeof item === 'object' &&
    'keyId' in item &&
    'pem' in item &&
    typeof item.keyId === 'number' &&
    typeof item.pem === 'string'
  );
}
export function createKeyReader() {
  let cached: { until: number; keys: Map<string, string> } | undefined;
  return async function googleKeys() {
    const { http, clock, timers } = requireRequestStore();
    if (cached && cached.until > clock.now()) return cached.keys;
    const controller = new AbortController();
    const timeout = timers.setTimeout(() => controller.abort(), 4000);
    try {
      const response = await http.fetch(
        'https://www.gstatic.com/admob/reward/verifier-keys.json',
        { redirect: 'error', signal: controller.signal }
      );
      if (!response.ok) throw new Error('AdMob keys unavailable');
      const keys = parseKeys(await response.json());
      cached = { keys, until: clock.now() + 3600000 };
      return keys;
    } finally {
      timers.clearTimeout(timeout);
    }
  };
}
export async function verifiedCompletion(
  raw: string,
  units: string[],
  load: ReturnType<typeof createKeyReader>
) {
  const parts = /^(.+)&signature=([\w=-]+)&key_id=(\d+)$/.exec(raw);
  if (!parts?.[1] || !parts[2] || !parts[3]) return null;
  const event = readEvent(parts[1], units);
  if (!event) return null;
  const key = (await load()).get(parts[3]);
  return key &&
    verify(
      'sha256',
      Buffer.from(parts[1]),
      key,
      Buffer.from(parts[2], 'base64url')
    )
    ? event
    : null;
}

function configuredUnit(unit: string | null, units: string[]) {
  return (
    !!unit && units.some((id) => mobileSeller(id) && id.split('/')[1] === unit)
  );
}
function hasUniqueFields(q: URLSearchParams) {
  return (
    new Set(q.keys()).size === q.size && !q.has('signature') && !q.has('key_id')
  );
}
function readEvent(query: string, units: string[]) {
  const q = new URLSearchParams(query);
  const ticket = q.get('custom_data') ?? '';
  const tid = q.get('transaction_id') ?? '';
  const unit = q.get('ad_unit');
  if (
    !hasUniqueFields(q) ||
    !configuredUnit(unit, units) ||
    !/^[-\da-f]{36}$/i.test(ticket) ||
    !/^[-\w]{1,128}$/.test(tid) ||
    q.get('reward_amount') !== '3' ||
    q.get('reward_item') !== 'games'
  )
    return null;
  return { ticket, tid };
}
