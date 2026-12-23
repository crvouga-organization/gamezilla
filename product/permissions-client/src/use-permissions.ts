import { useIsSignedIn } from '@product/auth-client/access-facts';
import { useMyId } from '@product/auth-client/use-current-user';
import type { QuotaDenialMeta } from '@product/permissions-shared/consume-quota-mutation';
import { consumeQuotaMutation } from '@product/permissions-shared/consume-quota-mutation';
import { evaluateQuota } from '@product/permissions-shared/evaluate-quota';
import { unitsSince } from '@product/permissions-shared/ledger-time';
import type {
  AppPolicyKey,
  AppQuota,
} from '@product/permissions-shared/permission-catalog';
import {
  isQuotaAction,
  PERMISSION,
} from '@product/permissions-shared/permission-catalog';
import { useClock } from '@platform/clock-client/solid';
import type { Decision } from '@platform/permissions-shared/decision';
import {
  decide,
  decideQuota,
  quotaWindowOf,
  resolveUnlockRef,
  treatmentOf,
} from '@platform/permissions-shared/decision';
import type {
  UiTreatment,
  UnlockEntry,
} from '@platform/permissions-shared/policy';
import { policyVersionOf } from '@platform/permissions-shared/policy';
import sql from '@platform/sql-shared/sql';
import { createQuery } from '@platform/sync-engine-client/create-query';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { useSyncEngine } from '@platform/sync-engine-client/sync-engine-context';
import { useCreateId } from '@platform/uuid-client/solid';
import type { Accessor } from 'solid-js';
import { usePermissionInputs } from './use-permission-subject';
import { usePrivacyDecision } from './use-privacy-decision';

export type Permissions = {
  readonly isLoading: Accessor<boolean>;
  readonly can: (action: AppPolicyKey) => Decision;
  readonly remaining: (quota: AppQuota) => number | null;
  readonly consume: (
    quota: AppQuota,
    idempotencyKey: string,
    amount?: number
  ) => Promise<Decision>;
  readonly gate: (
    action: AppPolicyKey,
    onDenied: (decision: Decision) => void
  ) => boolean;
  readonly treatment: (action: AppPolicyKey) => UiTreatment;
  readonly unlock: (decision: Decision) => UnlockEntry | undefined;
};

type LedgerRow = {
  readonly quota: string;
  readonly amount: number;
  readonly consumed_at: string;
};

function isDenialMeta(meta: unknown): meta is QuotaDenialMeta {
  if (typeof meta !== 'object' || meta === null) return false;
  if (!('decision' in meta)) return false;
  return typeof meta.decision === 'object' && meta.decision !== null;
}

function useQuotaLedger(myId: Accessor<string>): {
  readonly usedIn: (quota: string, startMs: number) => number;
  readonly isLoading: Accessor<boolean>;
} {
  const { rows, isLoading } = createQuery(
    () => sql<LedgerRow>`
    SELECT quota, amount, consumed_at
    FROM permissions_quota_ledger
    WHERE owner_id = ${myId()} AND deleted_at IS NULL
  `
  );
  const usedIn = (quota: string, startMs: number): number =>
    unitsSince(
      rows().filter((row) => row.quota === quota),
      startMs
    );
  return { usedIn, isLoading };
}

type QuotaLedger = ReturnType<typeof useQuotaLedger>;

type PermissionDeps = {
  readonly policy: ReturnType<typeof usePermissionInputs>['policy'];
  readonly subject: ReturnType<typeof usePermissionInputs>['subject'];
  readonly privacyDecision: ReturnType<typeof usePrivacyDecision>;
  readonly clock: ReturnType<typeof useClock>;
  readonly myId: ReturnType<typeof useMyId>;
  readonly signedIn: ReturnType<typeof useIsSignedIn>;
  readonly createId: ReturnType<typeof useCreateId>;
  readonly mutationClient: ReturnType<typeof useMutationClient>;
  readonly engine: ReturnType<typeof useSyncEngine>;
  readonly ledger: QuotaLedger;
};

type QuotaDecisionOf = (quota: AppQuota, amount: number) => Decision;

function quotaDecisionOf(deps: PermissionDeps): QuotaDecisionOf {
  return (quota, amount) => {
    const nowMs = deps.clock.now();
    const window = quotaWindowOf(deps.policy(), deps.subject(), quota, {
      nowMs,
    });
    const used =
      window === undefined ? 0 : deps.ledger.usedIn(quota, window.startMs);
    return decideQuota(deps.policy(), deps.subject(), quota, {
      used,
      nowMs,
      amount,
    });
  };
}

function canOf(
  deps: PermissionDeps,
  quotaDecision: QuotaDecisionOf
): Permissions['can'] {
  return (action) => {
    if (isQuotaAction(action)) return quotaDecision(action, 1);
    const decision = decide(deps.policy(), deps.subject(), action);
    return action === PERMISSION.profileDeleteAccount ||
      action === PERMISSION.profileExportData
      ? deps.privacyDecision(action, decision)
      : decision;
  };
}

function refusalOf(deps: PermissionDeps, meta: unknown): Decision {
  if (isDenialMeta(meta)) return meta.decision;
  return {
    allowed: false,
    reason: 'not_granted',
    policyVersion: policyVersionOf(deps.policy()),
  };
}

function grantedOf(deps: PermissionDeps, quota: AppQuota): Promise<Decision> {
  const nowMs = deps.clock.now();
  return evaluateQuota(
    { query: deps.mutationClient.query },
    {
      identity: {
        actorId: deps.myId(),
        accountId: deps.signedIn() ? deps.myId() : null,
        isAnon: !deps.signedIn(),
      },
      quota,
      nowMs,
      clientAtMs: nowMs,
      amount: 0,
      confirmedAtMs: deps.engine.status().lastSyncedAtMs,
    }
  );
}

function consumeOf(deps: PermissionDeps): Permissions['consume'] {
  return async (quota, idempotencyKey, amount = 1) => {
    const result = await deps.mutationClient.mutate(consumeQuotaMutation, {
      id: deps.createId(),
      quota,
      idempotencyKey,
      amount,
    });
    if (!result.ok) return refusalOf(deps, result.failures[0]?.meta);
    return grantedOf(deps, quota);
  };
}

export function usePermissions(): Permissions {
  const { policy, subject, isLoading: inputsLoading } = usePermissionInputs();
  const privacyDecision = usePrivacyDecision();
  const clock = useClock();
  const myId = useMyId();
  const signedIn = useIsSignedIn();
  const createId = useCreateId();
  const mutationClient = useMutationClient();
  const engine = useSyncEngine();
  const ledger = useQuotaLedger(myId);
  const deps: PermissionDeps = {
    policy,
    subject,
    privacyDecision,
    clock,
    myId,
    signedIn,
    createId,
    mutationClient,
    engine,
    ledger,
  };
  const isLoading = (): boolean => inputsLoading() || ledger.isLoading();
  const quotaDecision = quotaDecisionOf(deps);
  const can = canOf(deps, quotaDecision);

  return {
    isLoading,
    can,
    remaining: (quota) =>
      isLoading() ? null : (quotaDecision(quota, 0).remaining ?? null),
    consume: consumeOf(deps),
    gate: (action, onDenied) => {
      const decision = can(action);
      if (!decision.allowed) onDenied(decision);
      return decision.allowed;
    },
    treatment: (action) =>
      treatmentOf(policy(), action, isQuotaAction(action) ? 'quota' : 'grant'),
    unlock: (decision) =>
      decision.unlockRef === undefined
        ? undefined
        : resolveUnlockRef(policy(), decision.unlockRef),
  };
}
