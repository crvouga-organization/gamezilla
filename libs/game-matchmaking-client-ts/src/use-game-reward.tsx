import { useMyId } from '@libs/auth-client-ts/use-current-user';
import {
  useCanEarnMatchedGames,
  useDecision,
} from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { t } from '@lingui/core/macro';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { createEffect, createSignal } from 'solid-js';
import { useRewardRequests } from './reward-transport';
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
  const [failed, setFailed] = createSignal(false);
  const limited = () => canEarn() && denial()?.reason === 'quota_exhausted';
  const [offer, setOffer] = createSignal<{
    owner: string;
    ticket: string;
    placement: string;
  } | null>(null);
  useOffer(() => limited() && online() && me(), load, setOffer, setFailed);
  const actions = {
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
        onPress: () => {
          setFailed(false);
          if (busy() || current !== offer() || me() !== current.owner) return;
          setBusy(true);
          void play(current)
            .then(() => {
              if (current === offer()) setOffer(null);
            })
            .catch(() => setFailed(true))
            .finally(() => setBusy(false));
        },
      };
    },
  };
  return {
    watch: actions.watch,
    decorate: <T,>(view: T) =>
      view && limited()
        ? { ...view, body: actions.body(), action: actions.plans() }
        : view,
  };
}

function useOffer(
  ownerId: () => string | false,
  load: ReturnType<typeof useRewardRequests>['load'],
  setOffer: (offer: Awaited<ReturnType<typeof load>>) => void,
  setFailed: (value: boolean) => void
) {
  createEffect(ownerId, (owner) => {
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
  });
}
