import { useClientConfig } from '@product/app-config-client/use-client-config';
import { useSignInModal } from '@product/auth-client/auth-modals-context';
import {
  type Decision,
  resolveUnlockRef,
} from '@platform/permissions-shared/decision';
import { useRouter } from '@platform/ui-semantic-client/semantic-navigation';
import { usePermissionPolicy } from './use-permission-policy';

const CTA_ROUTE: Readonly<Record<string, string>> = {
  billing: '/more/billing',
  usage: '/more/usage',
};

export function unlockCtaRoute(target: string): string | undefined {
  return CTA_ROUTE[target];
}

export function useUnlockTarget(): (decision: Decision) => string | undefined {
  const config = useClientConfig();
  const policy = usePermissionPolicy(config);
  return (decision) =>
    decision.unlockRef === undefined
      ? undefined
      : resolveUnlockRef(policy(), decision.unlockRef)?.ctaTarget;
}

export function useUnlockRun(): (decision: Decision) => void {
  const target = useUnlockTarget();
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
