import { createTimedValue } from '@platform/clock-client/solid';
import type { Subject } from '@platform/policy-shared/subject';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useClientConfig } from '@product/app-config-client/use-client-config';
import { useMyId } from '@product/auth-client/use-current-user';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import { effectiveMembershipPolicy } from '@product/permissions-shared/membership-rules';
import { rulesFor } from '@product/permissions-shared/permission-rules-query';
import { resolveScopedSubject } from '@product/permissions-shared/resource-roles';
import { type Accessor, createMemo } from 'solid-js';
import { useAccessFacts } from './use-access-facts';
import { usePermissionPolicy } from './use-permission-policy';

export type AccessScopeAccessor = Accessor<AccessScope | undefined>;

export function usePermissionInputs(scope?: AccessScopeAccessor) {
  const config = useClientConfig();
  const basePolicy = usePermissionPolicy(config);
  const facts = useAccessFacts(config);
  const myId = useMyId();
  const accountId = () => {
    const id = facts.value()['accountId'];
    return typeof id === 'string' ? id : null;
  };
  const rules = createQuery(() => rulesFor(accountId()));
  const effective = createTimedValue(
    (nowMs) =>
      effectiveMembershipPolicy(basePolicy(), rules.rows(), accountId(), nowMs),
    ({ next }, nowMs) =>
      next === null ? null : Math.min(next, nowMs + 86_400_000)
  );
  const policy = () => effective().policy;
  const subject = createMemo(
    (): Subject =>
      resolveScopedSubject({
        policy: policy(),
        facts: facts.value(),
        actorId: myId(),
        scope: scope?.(),
      })
  );
  return {
    policy,
    subject,
    isLoading: () => facts.isLoading() || rules.isLoading(),
  };
}
