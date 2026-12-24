import { useDenialView } from '@product/permissions-client/denial-surface';
import { useDecision } from '@product/permissions-client/use-can';
import type { AppGrantKey } from '@product/permissions-shared/permission-catalog';
import type { DenialView } from '@platform/ui-semantic-client/semantic-state';
import { type Accessor, createMemo } from 'solid-js';

export type PrivacyActionAccess =
  | { readonly kind: 'allowed' }
  | { readonly kind: 'denied'; readonly denial: DenialView };

export function usePrivacyActionAccess(
  action: AppGrantKey,
  testId: string
): Accessor<PrivacyActionAccess> {
  const decision = useDecision(action);
  const denial = useDenialView({
    get decision() {
      return decision();
    },
    testId,
  });
  return createMemo<PrivacyActionAccess>(() =>
    decision().allowed
      ? { kind: 'allowed' }
      : { kind: 'denied', denial: denial() }
  );
}
