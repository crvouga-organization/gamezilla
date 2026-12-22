import { useClientConfig } from '@libs/app-config-client-ts/use-client-config';
import {
  isDecision,
  resolveUnlockRef,
} from '@pkgs/permissions-shared-ts/decision';
import { denialReasonTitle, unlockCopy } from './unlock-copy';
import { usePermissionPolicy } from './use-permission-policy';

export type Refusal = {
  readonly message: string;
  readonly meta?: Readonly<Record<string, unknown>>;
};

export type RefusalWords = (
  refusal: Refusal | undefined
) => string | undefined;

export function useRefusalWords(): RefusalWords {
  const policy = usePermissionPolicy(useClientConfig());
  return (refusal) => {
    const decision: unknown = refusal?.meta?.['decision'];
    if (!isDecision(decision) || decision.allowed) return refusal?.message;
    const entry =
      decision.unlockRef === undefined
        ? undefined
        : resolveUnlockRef(policy(), decision.unlockRef);
    const title =
      unlockCopy(entry?.titleKey) ?? denialReasonTitle(decision.reason);
    const body = unlockCopy(entry?.bodyKey);
    return body === undefined ? title : `${title}. ${body}`;
  };
}
