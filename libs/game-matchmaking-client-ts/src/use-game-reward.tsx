import { useOptionalClientEnv } from '@libs/app-env-client-ts/client-env-context';
import { useClientRequestAuth } from '@libs/auth-client-ts/use-client-request-auth';
import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useGetFreshAuthToken } from '@libs/auth-client-ts/use-fresh-auth-token';
import { useDenialView } from '@libs/permissions-client-ts/denial-surface';
import {
  useCanEarnMatchedGames,
  useDecision,
} from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { t } from '@lingui/core/macro';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { createEffect, createSignal } from 'solid-js';

type OwnedOffer = {
  readonly owner: string;
  readonly ticket: string;
  readonly placement: string;
};

function useRewardRequests() {
  const me = useMyId();
  const auth = useClientRequestAuth();
  const freshToken = useGetFreshAuthToken();
  const env = useOptionalClientEnv();
  const load = async (owner: string): Promise<OwnedOffer | null> => {
    const port = env?.matchedGameReward;
    if (port === undefined) return null;
    const sessionToken = await freshToken();
    if (!sessionToken || owner !== me()) return null;
    const offer = await port.startOffer({ ...auth, sessionToken });
    return offer === null ? null : { owner, ...offer };
  };
  const play = async (current: OwnedOffer): Promise<void> => {
    const port = env?.matchedGameReward;
    if (port === undefined) throw new Error('Reward unavailable');
    await port.playAndClaim(current, async () => {
      const sessionToken = await freshToken();
      return sessionToken && me() === current.owner
        ? { ...auth, sessionToken }
        : null;
    });
  };
  return { load, play };
}

function useOfferState(
  limited: () => boolean,
  online: () => boolean,
  load: (owner: string) => Promise<OwnedOffer | null>
) {
  const me = useMyId();
  const [offer, setOffer] = createSignal<OwnedOffer | null>(null);
  const [failed, setFailed] = createSignal(false);
  createEffect(
    () => limited() && online() && me(),
    (owner) => {
      setOffer(null);
      setFailed(false);
      if (!owner) return;
      let active = true;
      void load(owner).then((value) => {
        if (active) setOffer(value);
      });
      return () => {
        active = false;
      };
    }
  );
  return { offer, setOffer, failed, setFailed };
}

export function useGameReward(
  denial: () => Decision | null,
  online: () => boolean
) {
  const canEarn = useCanEarnMatchedGames();
  const me = useMyId();
  const { load, play } = useRewardRequests();
  const [busy, setBusy] = createSignal(false);
  const router = useRouter();
  const subscribe = useDecision(PERMISSION.billingSubscribe);
  const limited = () => canEarn() && denial()?.reason === 'quota_exhausted';
  const { offer, setOffer, failed, setFailed } = useOfferState(
    limited,
    online,
    load
  );
  const startWatch = (current: OwnedOffer) => {
    setFailed(false);
    if (busy() || current !== offer() || me() !== current.owner) return;
    setBusy(true);
    void play(current)
      .then(() => {
        if (current === offer()) setOffer(null);
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return {
    limited,
    plans: () =>
      subscribe().allowed
        ? {
            label: t`See Plus plans`,
            onPress: () => router.push('/more/billing'),
          }
        : undefined,
    body: () =>
      failed()
        ? t`The ad or reward could not be completed. Try again or come back at midnight UTC.`
        : t`Your daily games reset at midnight UTC. Plus includes unlimited matched games.`,
    watch: () => {
      if (!limited() || !online()) return undefined;
      const current = offer();
      if (!current || current.owner !== me()) return undefined;
      return {
        label: t`Watch an ad for 3 more games today`,
        onPress: () => startWatch(current),
      };
    },
  };
}

const ALLOWED: Decision = { allowed: true, policyVersion: '' };

export function useDenial(
  decision: () => Decision | null,
  testId: string
): () => ReturnType<ReturnType<typeof useDenialView>> | undefined {
  const view = useDenialView({
    get decision() {
      return decision() ?? ALLOWED;
    },
    testId,
  });
  return () => {
    const current = decision();
    return current === null || current.allowed ? undefined : view();
  };
}
