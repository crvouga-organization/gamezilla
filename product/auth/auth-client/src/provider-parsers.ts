import { GOOGLE_PROVIDER } from '@product/auth-shared/auth-entities';

const PROVIDER_LABELS: Record<string, string> = {
  [GOOGLE_PROVIDER]: 'Google',
};

export function providerLabel(provider: string): string {
  return PROVIDER_LABELS[provider] ?? provider;
}
