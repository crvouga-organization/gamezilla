import { parseForms } from '@platform/sign-in-inhouse-client/headless-form';
import type { OauthProviderId } from '@platform/sign-in-shared/sign-in-method';
import type { FaultRecorder } from '@platform/test-runtime-shared/fault-sites';

export type ProviderFaults = {
  readonly tokenEndpoint: 'ok' | 'server_error' | 'invalid_client';
  readonly userinfoEndpoint: 'ok' | 'server_error' | 'unauthorized';
  readonly denyConsent: boolean;
  readonly withholdRefreshToken: boolean;
  readonly stringBooleanClaims: boolean;
  readonly idTokenClockSkewSeconds: number;
  readonly idTokenSignedWithUnknownKey: boolean;
};

export const AUTH_FAULTS: Readonly<
  Record<string, { provider: OauthProviderId; patch: Partial<ProviderFaults> }>
> = {
  'google.token-500': {
    provider: 'google',
    patch: { tokenEndpoint: 'server_error' },
  },
  'google.invalid-client': {
    provider: 'google',
    patch: { tokenEndpoint: 'invalid_client' },
  },
  'google.userinfo-500': {
    provider: 'google',
    patch: { userinfoEndpoint: 'server_error' },
  },
  'google.userinfo-401': {
    provider: 'google',
    patch: { userinfoEndpoint: 'unauthorized' },
  },
  'google.deny': { provider: 'google', patch: { denyConsent: true } },
  'google.no-refresh-token': {
    provider: 'google',
    patch: { withholdRefreshToken: true },
  },
  'apple.token-500': {
    provider: 'apple',
    patch: { tokenEndpoint: 'server_error' },
  },
  'apple.deny': { provider: 'apple', patch: { denyConsent: true } },
  'apple.string-booleans': {
    provider: 'apple',
    patch: { stringBooleanClaims: true },
  },
  'apple.clock-ahead-2m': {
    provider: 'apple',
    patch: { idTokenClockSkewSeconds: 120 },
  },
  'apple.clock-ahead-10m': {
    provider: 'apple',
    patch: { idTokenClockSkewSeconds: 600 },
  },
  'apple.token-stale-2h': {
    provider: 'apple',
    patch: { idTokenClockSkewSeconds: -7200 },
  },
  'apple.unknown-key': {
    provider: 'apple',
    patch: { idTokenSignedWithUnknownKey: true },
  },
};

export const TOKEN_PATH: Readonly<Record<OauthProviderId, string>> = {
  google: '/token',
  apple: '/auth/token',
};

export const USERINFO_PATH = '/v1/userinfo';

export function failureStatus(
  fault: Exclude<ProviderFaults['tokenEndpoint' | 'userinfoEndpoint'], 'ok'>
): number {
  return fault === 'server_error' ? 500 : 401;
}

async function consentDenied(response: Response): Promise<boolean | null> {
  const location = response.headers.get('location');
  const fields = location
    ? new URL(location).searchParams
    : new URLSearchParams(parseForms(await response.clone().text())[0]?.hidden);
  if (fields.has('code')) return false;
  return fields.get('error_description') ===
    'The authorization request was declined'
    ? true
    : null;
}

export async function observeProvider({
  recorder,
  provider,
  faults,
  request,
  response,
}: {
  readonly recorder: FaultRecorder;
  readonly provider: OauthProviderId;
  readonly faults: ProviderFaults;
  readonly request: Request;
  readonly response: Response;
}): Promise<void> {
  const visit = (field: keyof ProviderFaults, applied = true) => {
    for (const [name, fault] of Object.entries(AUTH_FAULTS)) {
      if (provider !== fault.provider || !(field in fault.patch)) continue;
      recorder.visit(
        'setProviderFault',
        [name],
        applied && fault.patch[field] === faults[field]
      );
    }
  };
  const path = new URL(request.url).pathname;
  if (path === '/interaction') {
    const denied = await consentDenied(response);
    if (denied !== null) visit('denyConsent', denied);
    return;
  }
  const failed = (key: 'tokenEndpoint' | 'userinfoEndpoint') =>
    faults[key] !== 'ok' && response.status === failureStatus(faults[key]);
  if (path === USERINFO_PATH)
    visit('userinfoEndpoint', failed('userinfoEndpoint'));
  if (path !== TOKEN_PATH[provider] || request.method !== 'POST') return;
  visit('tokenEndpoint', failed('tokenEndpoint'));
  if (!response.ok || provider !== 'apple') return;
  visit('stringBooleanClaims');
  visit('idTokenClockSkewSeconds');
  visit('idTokenSignedWithUnknownKey');
}
