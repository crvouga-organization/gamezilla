import type { AuthErrorBody } from '@platform/sync-engine-shared/v2';

export function isAuthErrorBody(v: unknown): v is AuthErrorBody {
  return (
    typeof v === 'object' && v !== null && 'error' in v && v.error === 'auth'
  );
}
