import type { ClientEnv } from '@product/app-env-client/client-env';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { usePromoteSoloSpace } from './local-solo-spaces';

type ShareDetails = { readonly title?: string; readonly text: string };

export type SpaceLink = {
  readonly isNative: () => boolean;
  readonly copy: (spaceId: string, reason: string) => Promise<void>;
  readonly share: (
    spaceId: string,
    reason: string,
    details: ShareDetails
  ) => Promise<void>;
};

export function createSpaceLink(
  device: Pick<ClientEnv, 'origin' | 'clipboard' | 'shareLink'> | undefined,
  promote: (spaceId: string, reason: string) => Promise<void>
): SpaceLink {
  const copy: SpaceLink['copy'] = async (spaceId, reason) => {
    const url = `${device?.origin() ?? ''}/space/${spaceId}`;
    await Promise.all([
      promote(spaceId, reason),
      device?.clipboard.writeText(url),
    ]);
  };
  return {
    isNative: () => device?.shareLink !== undefined,
    copy,
    share: async (spaceId, reason, details) => {
      const shareLink = device?.shareLink;
      if (shareLink === undefined) return copy(spaceId, reason);
      await Promise.all([
        promote(spaceId, reason),
        shareLink(`/space/${spaceId}`, details),
      ]);
    },
  };
}

export function useSpaceLink(): SpaceLink {
  return createSpaceLink(useOptionalClientEnv(), usePromoteSoloSpace());
}
