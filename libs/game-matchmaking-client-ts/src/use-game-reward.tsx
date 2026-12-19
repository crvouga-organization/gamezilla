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
import { useHttpClient } from '@pkgs/http-client-client-ts/solid';
import type { Decision } from '@pkgs/permissions-shared-ts/decision';
import {
  useOpenExternalUrl,
  useRouter,
} from '@pkgs/ui-semantic-client-ts/semantic-navigation';
import { createEffect, createSignal } from 'solid-js';

export function useGameReward(
  denial: () => Decision | null,
  online: () => boolean
) {
  const canEarn = useCanEarnMatchedGames();
  const me = useMyId();
  const auth = useClientRequestAuth();
  const freshToken = useGetFreshAuthToken();
  const http = useHttpClient();
  const config = useConfigService();
  const open = useOpenExternalUrl();
  const router = useRouter();
  const subscribe = useDecision(PERMISSION.billingSubscribe);
  const [failed, setFailed] = createSignal(false);
  const limited = () => canEarn() && denial()?.reason === 'quota_exhausted';
  const [offer, setOffer] = createSignal<{ owner: string; url: string } | null>(
    null
  );
  const load = async (owner: string) => {
    try {
      setFailed(false);
      const sessionToken = await freshToken();
      if (!sessionToken || owner !== me()) return null;
      const response = await http.fetch(
        new URL('/api/rewards/start', config.getApiUrl()).href,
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
        !('url' in body) ||
        typeof body.url !== 'string' ||
        new URL(body.url).protocol !== 'https:'
      )
        return null;
      return { owner, url: body.url };
    } catch {
      return null;
    }
  };
  createEffect(
    () => limited() && online() && me(),
    (owner) => {
      setOffer(null);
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
        ? t`The ad could not open. Try again or come back at midnight UTC.`
        : t`Your daily games reset at midnight UTC. Plus includes unlimited matched games.`,
    watch: () => {
      if (!limited() || !online()) return undefined;
      const current = offer();
      if (!current || current.owner !== me()) return undefined;
      return {
        label: t`Watch an ad for 3 more games today`,
        onPress: () => {
          setFailed(false);
          void open(current.url).catch(() => setFailed(true));
        },
      };
    },
  };
}
