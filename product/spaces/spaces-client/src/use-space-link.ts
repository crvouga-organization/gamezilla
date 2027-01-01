import { useTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import type { ClientEnv } from '@product/app-env-client/client-env';
import { useOptionalClientEnv } from '@product/app-env-client/client-env-context';
import { untrack } from 'solid-js';
import {
  type LocalSoloSpaces,
  useOptionalLocalSoloSpaces,
  usePromoteSoloSpace,
} from './local-solo-spaces';
import { admissionLanded } from './space-admissions-in-flight';

type ShareDetails = { readonly title?: string; readonly text: string };
type LocalSpaces = Pick<LocalSoloSpaces, 'ready' | 'whenReady' | 'isLocal'>;
type Promote = ReturnType<typeof usePromoteSoloSpace>;

export type SpaceLink = {
  readonly isNative: () => boolean;
  readonly prepare: (
    spaceId: string,
    reason: string
  ) => (() => Promise<void>) | undefined;
  readonly copy: (spaceId: string, reason: string) => Promise<void>;
  readonly share: (
    spaceId: string,
    reason: string,
    details: ShareDetails
  ) => Promise<void>;
};

export function createSpaceLink(
  device: Pick<ClientEnv, 'origin' | 'clipboard' | 'shareLink'> | undefined,
  promote: Promote,
  spaces?: LocalSpaces | null
): SpaceLink {
  const prepare: SpaceLink['prepare'] = (spaceId, reason) => {
    if (spaces === null || (spaces?.ready() && !spaces.isLocal(spaceId)))
      return undefined;
    return async () => {
      if (spaces && !spaces.ready()) await spaces.whenReady();
      if (spaces && !spaces.isLocal(spaceId)) return;
      await promote(spaceId, reason);
      if (spaces?.isLocal(spaceId)) throw new Error('Space is still local');
    };
  };

  const send = async (
    spaceId: string,
    reason: string,
    details?: ShareDetails
  ): Promise<void> => {
    if (!device) throw new Error('Sharing is unavailable');
    const prepareLink = prepare(spaceId, reason);
    if (prepareLink) await prepareLink();
    const path = `/space/${spaceId}`;
    if (details && device.shareLink) return device.shareLink(path, details);
    return device.clipboard.writeText(`${device.origin()}${path}`);
  };

  return {
    isNative: () => device?.shareLink !== undefined,
    prepare,
    copy: (spaceId, reason) => send(spaceId, reason),
    share: send,
  };
}

export function useSpaceLink(): SpaceLink {
  const engine = useSyncEngineInstance();
  const timers = useTimers();
  const promote = usePromoteSoloSpace((mutationId) =>
    admissionLanded(engine, { mutationId, timers })
  );
  return createSpaceLink(
    useOptionalClientEnv(),
    promote,
    useOptionalLocalSoloSpaces()
  );
}

export function useResumeInterruptedShare(
  spaceId: () => string,
  spaces: Pick<LocalSoloSpaces, 'ready' | 'isSharing' | 'whileKept'> | null,
  promote: Promote
): void {
  createSteadyEffect(
    () => (spaces?.ready() ? spaceId() : undefined),
    (id) => {
      if (!id || !spaces || !untrack(() => spaces.isSharing(id))) return;
      let current = true;
      const resumeIfInterrupted = async () => {
        const kept = await spaces.whileKept(id, async () => undefined);
        if (current && !kept && spaces.isSharing(id))
          await promote(id, 'share-again');
      };
      void resumeIfInterrupted().catch(() => undefined);
      return () => {
        current = false;
      };
    }
  );
}
