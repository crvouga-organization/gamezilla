import { expect, test } from 'bun:test';
import { useSpaceCardsComplete } from '@pkgs/collab-ui-client-ts/space-directory';
import { preloadSpaceCards } from '@pkgs/collab-ui-client-ts/testing';
import { createRoot, createSignal, flush } from 'solid-js';

test('loaded card actions remain ready and release their listing dependency', async () => {
  const [listed, setListed] = createSignal(false);
  let reads = 0;
  const { complete, dispose } = createRoot((dispose) => ({
    complete: useSpaceCardsComplete(() => {
      reads++;
      return listed();
    }),
    dispose,
  }));
  try {
    flush();
    setListed(true);
    flush();
    await preloadSpaceCards();
    flush();
    expect(complete()).toBe(true);
    const settled = reads;
    setListed(false);
    flush();
    expect(complete()).toBe(true);
    setListed(true);
    flush();
    expect(reads).toBe(settled);
  } finally {
    dispose();
  }
});
