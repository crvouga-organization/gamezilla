import { useConfigService } from '@libs/auth-client-ts/config-service-context';
import { useClientRequestAuth } from '@libs/auth-client-ts/use-client-request-auth';
import { useMyId } from '@libs/auth-client-ts/use-current-user';
import { useGetFreshAuthToken } from '@libs/auth-client-ts/use-fresh-auth-token';
import { clientAuthHeaders } from '@libs/auth-shared-ts/client-request-auth';
import {
  useCanEarnMatchedGames,
  useDecision,
} from '@libs/permissions-client-ts/use-can';
import { PERMISSION } from '@libs/permissions-shared-ts/permission-catalog';
import { t } from '@lingui/core/macro';
import { rewardProvider } from '@pkgs/device-client-ts/reward-provider';
import { useHttpClient } from '@pkgs/http-client-client-ts/solid';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import { useRouter } from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { createEffect, createSignal } from 'solid-js';
import { playH5Reward } from './wall-h5-reward';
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
}

function useRewardRequests() {
  const me = useMyId();
  const auth = useClientRequestAuth();
  const freshToken = useGetFreshAuthToken();
  const http = useHttpClient();
  const config = useConfigService();
  const provider = rewardProvider();
  const load = async (owner: string) => {
    try {
      const sessionToken = await freshToken();
      if (!sessionToken || owner !== me()) return null;
      const response = await http.fetch(
        new URL(
          '/api/rewards/start?platform=' + (provider?.platform ?? 'web'),
          config.getApiUrl()
        ).href,
        {
          method: 'POST',
          headers: clientAuthHeaders({ ...auth, sessionToken }),
          body: '{}',
        }
      );
      if (!response.ok) return null;
      const body: unknown = await response.json();
      if (
        !body ||
        typeof body !== 'object' ||
        !('ticket' in body) ||
        typeof body.ticket !== 'string' ||
        !('placement' in body) ||
        typeof body.placement !== 'string'
      )
        return null;
      return { owner, ticket: body.ticket, placement: body.placement };
    } catch {
      return null;
    }
  };
  const play = async (current: {
    owner: string;
    placement: string;
    ticket: string;
  }) => {
    if (provider) {
      await provider.play(current.placement, current.ticket);
      return;
    }
    await playH5Reward(current.placement);
    const sessionToken = await freshToken();
    if (!sessionToken || me() !== current.owner)
      throw new Error('Session changed');
    const response = await http.fetch(
      new URL('/api/rewards/web', config.getApiUrl()).href,
      {
        method: 'POST',
        headers: {
          ...clientAuthHeaders({ ...auth, sessionToken }),
          'Content-Type': 'text/plain',
        },
        body: current.ticket,
      }
    );
    if (!response.ok) throw new Error('Reward unavailable');
  };
  return { load, play };
}
