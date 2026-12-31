import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import { type Accessor, createSignal } from 'solid-js';
import { useOptionalLocalSoloSpaces } from './local-solo-spaces';

export type SpaceLinkRead = {
  readonly answered: Accessor<boolean>;
  readonly askAgain: () => void;
};

export function useSpaceByLink(spaceId: Accessor<string>): SpaceLinkRead {
  const sync = useSyncEngineInstance();
  const localSoloSpaces = useOptionalLocalSoloSpaces();
  const [repeats, setRepeats] = createSignal(0);
  const [answered, setAnswered] = createSteadySignal(spaceId, () => false);
  createSteadyEffect(
    () => ({
      id: spaceId(),
      repeats: repeats(),
      soloReady: localSoloSpaces?.ready() ?? true,
      isLocal: localSoloSpaces?.isLocal(spaceId()) ?? false,
    }),
    ({ id, soloReady, isLocal }) => {
      if (id.length === 0 || !soloReady) return;
      if (isLocal) {
        setAnswered(true);
        return;
      }
      const handle = sync.subscribeQueries([
        { name: spaceByLink.name, params: { spaceId: id } },
      ]);
      let live = true;
      void handle.ready.then((ready) => {
        if (live && ready) setAnswered(true);
      });
      return () => {
        live = false;
        handle.unsubscribe();
      };
    }
  );
  return {
    answered,
    askAgain: () => {
      setRepeats((count) => count + 1);
    },
  };
}
