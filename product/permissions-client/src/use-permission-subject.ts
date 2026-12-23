import { useClientConfig } from '@product/app-config-client/use-client-config';
import { useMyId } from '@product/auth-client/use-current-user';
import type { AccessScope } from '@product/permissions-shared/access-scope';
import { resolveScopedSubject } from '@product/permissions-shared/resource-roles';
import type { Subject } from '@platform/permissions-shared/subject';
import { type Accessor, createMemo } from 'solid-js';
import { useAccessFacts } from './use-access-facts';
import { usePermissionPolicy } from './use-permission-policy';

export type AccessScopeAccessor = Accessor<AccessScope | undefined>;

export function usePermissionInputs(scope?: AccessScopeAccessor) {
  const config = useClientConfig();
  const policy = usePermissionPolicy(config);
  const facts = useAccessFacts(config);
  const myId = useMyId();
  const subject = createMemo(
    (): Subject =>
      resolveScopedSubject({
        policy: policy(),
        facts: facts.value(),
        actorId: myId(),
        scope: scope?.(),
      })
  );
  return { policy, subject, isLoading: facts.isLoading };
}
