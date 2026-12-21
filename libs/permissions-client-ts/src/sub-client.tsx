import { useIsSignedIn } from '@libs/auth-client-ts/access-facts';
import { useSignInModal } from '@libs/auth-client-ts/auth-modals-context';
import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { begunGamesSql } from '@libs/permissions-shared-ts/matched-game-allowance';
import {
  ACTION,
  LIMIT,
  PERMISSION,
} from '@libs/permissions-shared-ts/permission-catalog';
import { defineSubClient } from '@libs/sub-client-ts/client';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import sql from '@pkgs/sql-root-shared-ts/sql';
import { createQuery } from '@pkgs/sync-engine-client-ts/create-query';
import { useSyncEngine } from '@pkgs/sync-engine-client-ts/sync-engine-context';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import type { JSX } from '@solidjs/web';
import { createEffect, createMemo, createSignal } from 'solid-js';
import { type RewardOffer, useRewardRequests } from './reward-transport';
import {
  type UsageQuotaRow,
  type UsageRechargeState,
  UsageScreenView,
} from './usage-screen-view';
import {
  useCanEarnMatchedGames,
  useDecision,
  useLimitRead,
  useMatchedGameAllowance,
} from './use-can';
import { usePermissions } from './use-permissions';

type HostedCountRow = { readonly hosted: number | string };

function quotaRowFromDecision(decision: Decision): UsageQuotaRow {
  if (decision.limit === undefined) {
    return { remaining: null, limit: null };
  }
  const remaining = decision.allowed
    ? (decision.remaining ?? 0) + 1
    : (decision.remaining ?? 0);
  return { remaining, limit: decision.limit };
}

function useUsageOffer(args: {
  readonly enabled: () => boolean;
  readonly owner: () => string;
  readonly load: (owner: string) => Promise<RewardOffer | null>;
  readonly play: (offer: RewardOffer) => Promise<void>;
}) {
  const [offer, setOffer] = createSignal<RewardOffer | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [nonce, setNonce] = createSignal(0);

  createEffect(
    () => (args.enabled() ? `${args.owner()}:${nonce()}` : false),
    (key) => {
      setOffer(null);
      setFailed(false);
      if (!key) return;
      const owner = args.owner();
      let active = true;
      void args.load(owner).then((next) => {
        if (active) setOffer(next);
      });
      return () => {
        active = false;
      };
    }
  );

  const onWatchAd = (): void => {
    const current = offer();
    if (!current || busy() || current.owner !== args.owner()) return;
    setFailed(false);
    setBusy(true);
    void args
      .play(current)
      .then(() => {
        if (current === offer()) {
          setOffer(null);
          setNonce((count) => count + 1);
        }
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };

  return { offer, busy, failed, onWatchAd };
}

type LedgerUsageQuota =
  | typeof ACTION.onlineGameStart
  | typeof ACTION.puzzlePlayStart
  | typeof ACTION.puzzleRatedSolve
  | typeof ACTION.puzzleHintUse;

function readLedgerQuotaRow(
  permissions: ReturnType<typeof usePermissions>,
  quota: LedgerUsageQuota
): UsageQuotaRow {
  const decision = permissions.can(quota);
  return {
    remaining: permissions.remaining(quota),
    limit: decision.limit ?? null,
  };
}

function useUsageQuotas(me: () => string) {
  const permissions = usePermissions();
  const begunGames = createQuery(() => begunGamesSql(me()));
  const matched = useMatchedGameAllowance(() =>
    begunGames.rows().map((row) => row.created_at)
  );
  const hostedQuery = createQuery(
    () => sql<HostedCountRow>`
      SELECT COUNT(*) AS hosted
      FROM spaces
      WHERE stopped_at IS NULL AND ended_at IS NULL
        AND deleted_at IS NULL
        AND (host_member_id = ${me()} OR host_account_id = ${me()})
    `
  );
  const hostedCount = createMemo(() =>
    Number(hostedQuery.rows()[0]?.hosted ?? 0)
  );
  const hostedLimit = useLimitRead(LIMIT.hostedSpaces, hostedCount);

  const matchedGames = createMemo(() =>
    quotaRowFromDecision(matched.decision())
  );
  const onlineGames = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.onlineGameStart)
  );
  const puzzlesPlayed = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.puzzlePlayStart)
  );
  const ratedPuzzles = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.puzzleRatedSolve)
  );
  const puzzleHints = createMemo(() =>
    readLedgerQuotaRow(permissions, ACTION.puzzleHintUse)
  );
  const hostedSpaces = createMemo(() => ({
    active: hostedCount(),
    limit: hostedLimit.decision().limit ?? null,
  }));
  const isLoading = (): boolean =>
    permissions.isLoading() ||
    matched.isLoading() ||
    begunGames.isLoading() ||
    hostedQuery.isLoading() ||
    hostedLimit.isLoading();

  return {
    matchedGames,
    onlineGames,
    puzzlesPlayed,
    ratedPuzzles,
    puzzleHints,
    hostedSpaces,
    isLoading,
  };
}

export function UsageScreen(): JSX.Element {
  const me = useMyId();
  const signedIn = useIsSignedIn();
  const signIn = useSignInModal();
  const router = useRouter();
  const engine = useSyncEngine();
  const canEarn = useCanEarnMatchedGames();
  const subscribe = useDecision(PERMISSION.billingSubscribe);
  const { load, play } = useRewardRequests();
  const quotas = useUsageQuotas(me);

  const online = (): boolean => engine.status().online;
  const offerState = useUsageOffer({
    enabled: () => canEarn() && online() && Boolean(me()),
    owner: me,
    load,
    play,
  });

  const recharge = createMemo((): UsageRechargeState | null => {
    if (!canEarn()) return null;
    const current = offerState.offer();
    return {
      available: current !== null && current.owner === me(),
      busy: offerState.busy(),
      failed: offerState.failed(),
      onWatchAd: offerState.onWatchAd,
    };
  });

  return (
    <UsageScreenView
      isLoading={quotas.isLoading()}
      online={online()}
      matchedGames={quotas.matchedGames()}
      onlineGames={quotas.onlineGames()}
      puzzlesPlayed={quotas.puzzlesPlayed()}
      ratedPuzzles={quotas.ratedPuzzles()}
      puzzleHints={quotas.puzzleHints()}
      hostedSpaces={quotas.hostedSpaces()}
      recharge={recharge()}
      canSubscribe={subscribe().allowed}
      canSignIn={!signedIn()}
      onOpenBilling={() => router.push('/more/billing')}
      onSignIn={() => signIn.open()}
    />
  );
}

export const PERMISSIONS_CLIENT = defineSubClient({
  name: 'permissions',
  routes: [
    {
      path: '/more/usage',
      component: UsageScreen,
    },
  ],
});
