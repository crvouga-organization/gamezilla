import type { Decision } from '@platform/policy-shared/decision';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { useSignInModal } from '@product/auth-client/auth-modals-context';
import { useUnlockEntry } from './use-permission-policy';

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
    if (cta === 'signup') signIn.open();
    if (cta === 'usage') router.push('/more/usage');
  };
}
