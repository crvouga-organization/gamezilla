import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { spaceByLink } from '@product/spaces-shared/space-queries';
import { type Accessor, createSignal } from 'solid-js';

export type SpaceLinkRead = {
  readonly answered: Accessor<boolean>;
  readonly askAgain: () => void;
};

export function useSpaceByLink(spaceId: Accessor<string>): SpaceLinkRead {
  const sync = useSyncEngineInstance();
  const [repeats, setRepeats] = createSignal(0);
  const [answered, setAnswered] = createSteadySignal(spaceId, () => false);
  createSteadyEffect(
    () => ({ id: spaceId(), repeats: repeats() }),
    ({ id }) => {
      if (id.length === 0) return;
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
