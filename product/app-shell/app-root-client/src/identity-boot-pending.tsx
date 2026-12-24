import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { reloadApp } from '@product/app-root-shared/reload-app';
import { useTimers } from '@platform/clock-client/solid';
import { requestBugReport } from '@product/feedback-client/request-bug-report';
import { useLogger } from '@platform/logger-client/solid';
import type { JSX } from '@solidjs/web';
import { createSignal, onSettled } from 'solid-js';
import { IdentityBootScreenView } from './identity-boot-screen-view';

export const IDENTITY_BOOT_DEADLINE_MS = 10_000;

/** Runs the identity deadline and renders `IdentityBootScreenView`. */
export function IdentityBootPending(): JSX.Element {
  const env = useOptionalClientEnv();
  const timers = useTimers();
  const log = useLogger('identity-boot');
  const [stuck, setStuck] = createSignal(false);
  onSettled(() => {
    const timer = timers.setTimeout(() => {
      log.error('local identity did not become ready');
      setStuck(true);
    }, IDENTITY_BOOT_DEADLINE_MS);
    return () => timers.clearTimeout(timer);
  });
  return (
    <IdentityBootScreenView
      status={stuck() ? 'stuck' : 'pending'}
      onReload={() => (env !== undefined ? env.hardReload('/') : reloadApp())}
      onReportBug={() => requestBugReport()}
    />
  );
}
