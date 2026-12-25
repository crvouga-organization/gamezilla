import { expect, test } from 'bun:test';
import { createRoot, createSignal, flush } from 'solid-js';
import { idsThroughDrops } from '../src/ids-through-drops';

test('a dropped connection keeps the known people, so returning never resubscribes and re-locks the space', () => {
  const [ids, setIds] = createSignal<readonly string[]>(['alice', 'bob']);
  const [live, setLive] = createSignal(true);
  const { kept, dispose } = createRoot((end) => ({
    kept: idsThroughDrops(ids, live),
    dispose: end,
  }));
  expect(kept()).toEqual(['alice', 'bob']);
  setLive(false);
  setIds([]);
  flush();
  expect(kept()).toEqual(['alice', 'bob']);
  setIds(['alice']);
  setLive(true);
  flush();
  expect(kept()).toEqual(['alice']);
  dispose();
});
