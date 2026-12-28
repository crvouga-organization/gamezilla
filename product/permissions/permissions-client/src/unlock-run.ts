import type { Decision } from '@platform/policy-shared/decision';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSignInModal } from '@product/auth-client/auth-modals-context';
import { useUnlockEntry } from './use-permission-policy';

const CTA_ROUTE: Readonly<Record<string, string>> = {
  billing: '/more/billing',
  usage: '/more/usage',
};

export function unlockCtaRoute(target: string): string | undefined {
  return CTA_ROUTE[target];
}

export function useUnlockTarget(): (decision: Decision) => string | undefined {
  const unlock = useUnlockEntry();
  return (decision) => unlock(decision)?.ctaTarget;
}

export function useUnlockRun(
  target = useUnlockTarget()
): (decision: Decision) => void {
  const signIn = useSignInModal();
  const router = useRouter();
  return (decision) => {
    const cta = target(decision);
    if (cta === undefined) return;
    if (cta === 'signup') {
      signIn.open();
      return;
    }
    const route = unlockCtaRoute(cta);
    if (route !== undefined) router.push(route);
  };
}
