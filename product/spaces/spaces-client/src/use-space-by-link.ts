import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import type { Accessor } from 'solid-js';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';

export type SpaceLinkRead = {
  readonly answered: Accessor<boolean>;
  readonly askAgain: () => void;
};

export function useSpaceByLink(spaceId: Accessor<string>): SpaceLinkRead {
  const sync = useSyncEngineInstance();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  let activeLink: { readonly spaceId: string } | undefined;
  const [answered, setAnswered] = createSteadySignal(spaceId, () => false);
  createSteadyEffect(
    () => ({
      id: spaceId(),
      soloReady: localSoloSpaces?.ready() ?? true,
      isLocal: localSoloSpaces?.isLocal(spaceId()) ?? false,
    }),
    ({ id, soloReady, isLocal }) => {
      if (id.length === 0 || !soloReady) return;
      if (isLocal) {
        setAnswered(true);
        return;
      }
      const params = { spaceId: id };
      const handle = sync.subscribeQueries([
        { name: spaceByLink.name, params },
      ]);
      activeLink = params;
      void handle.ready.then((ready) => {
        if (activeLink === params && ready) setAnswered(true);
      });
      return () => {
        activeLink = undefined;
        handle.unsubscribe();
      };
    }
  );
  return {
    answered,
    askAgain: () => {
      if (!activeLink) return;
      sync
        .subscribeQuery(spaceByLink.name, activeLink, { asksAgain: true })
        .unsubscribe();
    },
  };
}
