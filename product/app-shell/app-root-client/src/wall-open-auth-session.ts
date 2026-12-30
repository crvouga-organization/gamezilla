import type { OpenAuthSession } from '@platform/sign-in-shared/auth-client-port';

export function createWallOpenAuthSession(): OpenAuthSession {
  return (authorizationUrl) => {
    window.location.assign(authorizationUrl);
    return new Promise<never>(() => undefined);
  };
}
