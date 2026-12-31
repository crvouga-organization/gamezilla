import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useAppLifecycle } from '@platform/device-client/solid';
import { onAppResume } from '@platform/device-shared/web-app-lifecycle';
import type { AuthClientPort } from '@platform/sign-in-shared/auth-client-port';
import type { Accessor } from 'solid-js';
import {
  AuthBridgeRefresh,
  type AuthBridgeRefreshDeps,
  isRefreshDue,
} from './auth-bridge-refresh';
import { SessionBearerTokenResolver } from './resolve-session-bearer-token';

export const DUE_CHECK_EVERY_MS = 60 * 60 * 1000;

type RefreshWhenDueArgs = {
  readonly enabled: Accessor<boolean>;
  readonly port: AuthClientPort;
  readonly expiresAt: Accessor<string | null>;
  readonly externalUserId: Accessor<string | null>;
  readonly deps: Accessor<AuthBridgeRefreshDeps>;
};

async function refreshWhenDue(args: RefreshWhenDueArgs): Promise<void> {
  const deps = args.deps();
  const expiresAt = args.expiresAt();
  if (!isRefreshDue({ deps, expiresAt })) return;
  const token = await new SessionBearerTokenResolver(deps.timers).resolve(
    args.port
  );
  if (token === null) return;
  await new AuthBridgeRefresh(deps).runRefresh({
    token,
    expiresAt,
    externalUserId: args.externalUserId(),
    force: true,
  });
}

export function useRefreshWhenDue(args: RefreshWhenDueArgs): void {
  const lifecycle = useAppLifecycle();
  const timers = useTimers();
  createSteadyEffect(
    () => args.enabled(),
    (enabled) => {
      if (!enabled) return;
      const stopWatching = onAppResume(lifecycle, () => {
        void refreshWhenDue(args);
      });
      const everyHour = timers.setInterval(() => {
        if (!lifecycle.isForeground() || !lifecycle.isOnline()) return;
        void refreshWhenDue(args);
      }, DUE_CHECK_EVERY_MS);
      return () => {
        timers.clearInterval(everyHour);
        stopWatching();
      };
    }
  );
}
