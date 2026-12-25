import { createSecureStorageItem } from '@platform/secure-storage-client/solid';
import type { GetFreshTokenOptions } from '@platform/sign-in-shared/auth-client-port';
import { SESSION_TOKEN_KEY } from '@product/auth-shared/auth-storage-keys';
import type { Accessor } from 'solid-js';
import { useAuthClientPort } from './auth-client-provider';

export function useFreshAuthToken(): Accessor<string | null> {
  const item = createSecureStorageItem(SESSION_TOKEN_KEY);
  return () => item.value() || null;
}

export type GetFreshAuthTokenFn = (
  options?: GetFreshTokenOptions
) => Promise<string | null>;

export function useGetFreshAuthToken(): GetFreshAuthTokenFn {
  const port = useAuthClientPort();
  return (options) => port.getFreshToken(options);
}
