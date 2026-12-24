import type { OpenAuthSession } from '@platform/sign-in-shared/open-auth-session';

export type { OpenAuthSession } from '@platform/sign-in-shared/open-auth-session';

export function createWallOpenAuthSession(): OpenAuthSession {
  return (authorizationUrl) => {
    window.location.assign(authorizationUrl);
    return new Promise<never>(() => undefined);
  };
}
