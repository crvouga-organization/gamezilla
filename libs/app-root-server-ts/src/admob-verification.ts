import { verify } from 'node:crypto';
import { requireRequestStore } from '@libs/app-root-shared-ts/request-scope';
import {
  mobileSeller,
  webSeller,
} from '@libs/app-root-shared-ts/reward-sellers';

export type RewardConfiguration = {
  readonly web: string;
  readonly android: string;
  readonly ios: string;
};

export type RewardCompletionEvent = {
  readonly ticket: string;
  readonly tid: string;
};

export async function rewardConfiguration(): Promise<RewardConfiguration> {
  const { secretStore } = requireRequestStore();
  const values = await secretStore.getOptionalMany([
    'ADSENSE_CLIENT_ID',
    'ADSENSE_H5_ENABLED',
    'ADMOB_ANDROID_UNIT',
    'ADMOB_IOS_UNIT',
  ]);
  const get = (key: string) => values[key]?.readSecretValue().trim() ?? '';
  const unit = (key: string) => (mobileSeller(get(key)) ? get(key) : '');
  const client = get('ADSENSE_CLIENT_ID');
  return {
    web:
      get('ADSENSE_H5_ENABLED') === 'true' && webSeller(client) ? client : '',
    android: unit('ADMOB_ANDROID_UNIT'),
    ios: unit('ADMOB_IOS_UNIT'),
  };
}

function parseGoogleKeyEntry(item: unknown): readonly [string, string] | null {
  if (!item || typeof item !== 'object') return null;
  const keyId: unknown = Reflect.get(item, 'keyId');
  const pem: unknown = Reflect.get(item, 'pem');
  if (typeof keyId !== 'number' || typeof pem !== 'string') return null;
  return [String(keyId), pem];
}

function parseGoogleKeys(data: unknown): Map<string, string> {
  const keys = new Map<string, string>();
  if (!data || typeof data !== 'object') return keys;
  const entries: unknown = Reflect.get(data, 'keys');
  if (!Array.isArray(entries)) return keys;
  for (const item of entries) {
    const entry = parseGoogleKeyEntry(item);
    if (entry !== null) keys.set(entry[0], entry[1]);
  }
  return keys;
}

export function createGoogleKeyLoader(): () => Promise<Map<string, string>> {
  let cached: { until: number; keys: Map<string, string> } | undefined;
  return async () => {
    const { http, clock, timers } = requireRequestStore();
    if (cached && cached.until > clock.now()) return cached.keys;
    const controller = new AbortController();
    const handle = timers.setTimeout(() => controller.abort(), 4000);
    let response: Response;
    try {
      response = await http.fetch(
        'https://www.gstatic.com/admob/reward/verifier-keys.json',
        { redirect: 'error', signal: controller.signal }
      );
    } finally {
      timers.clearTimeout(handle);
    }
    if (!response.ok) throw new Error('AdMob keys unavailable');
    const keys = parseGoogleKeys(await response.json());
    if (!keys.size) throw new Error('Empty AdMob keys');
    cached = { keys, until: clock.now() + 3_600_000 };
    return keys;
  };
}

type ParsedAdMobQuery = {
  readonly payload: string;
  readonly signature: string;
  readonly keyId: string;
  readonly ticket: string;
  readonly tid: string;
};

function matchesUnit(unit: string | null, units: readonly string[]): boolean {
  return (
    unit !== null &&
    units.some((id) => mobileSeller(id) && id.split('/')[1] === unit)
  );
}

function hasValidAdMobParams(
  q: URLSearchParams,
  units: readonly string[]
): boolean {
  const hasDuplicates = new Set(q.keys()).size !== q.size;
  if (hasDuplicates || q.has('signature') || q.has('key_id')) return false;
  return (
    matchesUnit(q.get('ad_unit'), units) &&
    q.get('reward_amount') === '3' &&
    q.get('reward_item') === 'games'
  );
}

function parseAdMobQuery(
  raw: string,
  units: readonly string[]
): ParsedAdMobQuery | null {
  const parts = /^(.+)&signature=([\w=-]+)&key_id=(\d+)$/.exec(raw);
  if (!parts?.[1] || !parts[2] || !parts[3]) return null;
  const q = new URLSearchParams(parts[1]);
  const ticket = q.get('custom_data') ?? '';
  const tid = q.get('transaction_id') ?? '';
  if (
    !hasValidAdMobParams(q, units) ||
    !/^[-\da-f]{36}$/i.test(ticket) ||
    !/^[-\w]{1,128}$/.test(tid)
  )
    return null;
  return {
    payload: parts[1],
    signature: parts[2],
    keyId: parts[3],
    ticket,
    tid,
  };
}

export async function verifiedCompletion(
  raw: string,
  units: readonly string[],
  load: () => Promise<Map<string, string>>
): Promise<RewardCompletionEvent | null> {
  const parsed = parseAdMobQuery(raw, units);
  if (parsed === null) return null;
  const key = (await load()).get(parsed.keyId);
  if (!key) return null;
  const ok = verify(
    'sha256',
    Buffer.from(parsed.payload),
    key,
    Buffer.from(parsed.signature, 'base64url')
  );
  return ok ? { ticket: parsed.ticket, tid: parsed.tid } : null;
}
