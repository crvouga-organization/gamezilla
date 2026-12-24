import { useConfigService } from '@product/auth-client/config-service-context';
import { useClientRequestAuth } from '@product/auth-client/use-client-request-auth';
import { useMyId } from '@product/auth-client/use-current-user';
import { useGetFreshAuthToken } from '@product/auth-client/use-fresh-auth-token';
import { clientAuthHeaders } from '@product/auth-shared/client-request-auth';
import { useRewardProvider } from '@platform/device-client/solid';
import { useHttpClient } from '@platform/http-context-client/solid';

export type RewardOffer = {
  readonly owner: string;
  readonly placement: string;
  readonly ticket: string;
};

export function useRewardRequests() {
  const me = useMyId();
  const auth = useClientRequestAuth();
  const freshToken = useGetFreshAuthToken();
  const http = useHttpClient();
  const config = useConfigService();
  const provider = useRewardProvider();

  const load = async (owner: string): Promise<RewardOffer | null> => {
    try {
      const sessionToken = await freshToken();
      if (!provider || !sessionToken || owner !== me()) return null;
      const response = await http.fetch(
        new URL(
          '/api/rewards/start?platform=' + provider.platform,
          config.getApiUrl()
        ).href,
        {
          method: 'POST',
          headers: clientAuthHeaders({ ...auth, sessionToken }),
          body: '{}',
        }
      );
      if (!response.ok) return null;
      return await readOffer(response, owner);
    } catch {
      return null;
    }
  };

  const play = async (current: RewardOffer): Promise<void> => {
    if (!provider) throw new Error('Ads unavailable');
    await provider.play(current.placement, current.ticket);
    if (provider.platform !== 'web') return;
    const sessionToken = await freshToken();
    if (!sessionToken || me() !== current.owner) {
      throw new Error('Session changed');
    }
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

async function readOffer(
  response: Response,
  owner: string
): Promise<RewardOffer | null> {
  const body: unknown = await response.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('ticket' in body) ||
    typeof body.ticket !== 'string' ||
    !('placement' in body) ||
    typeof body.placement !== 'string'
  ) {
    return null;
  }
  return { owner, ticket: body.ticket, placement: body.placement };
}
