import { useSyncEngineInstance } from '@platform/sync-engine-client/sync-engine-context';
import { spaceByLink } from '@product/spaces-shared/space-by-link-query';
import { type Accessor, createEffect, createSignal } from 'solid-js';

export type SpaceLinkRead = {
  readonly answered: Accessor<boolean>;
  readonly askAgain: () => void;
};

export function useSpaceByLink(spaceId: Accessor<string>): SpaceLinkRead {
  const sync = useSyncEngineInstance();
  const [repeats, setRepeats] = createSignal(0);
  const [answered, setAnswered] = createSignal(() => {
    spaceId();
    return false;
  });
  createEffect(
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
