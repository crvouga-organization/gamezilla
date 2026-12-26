import { expect, test } from 'bun:test';
import { createIdPages } from '@platform/sync-engine-client/create-query';
import { createRoot, createSignal, flush } from 'solid-js';

test('query batches retain complete watches when IDs reorder, grow or churn', () => {
  const { pages, setIds, dispose } = createRoot((dispose) => {
    const [ids, setIds] = createSignal(['e', 'd', 'c', 'b', 'a', '', 'a']);
    const pages = createIdPages(ids, 2);
    return { pages, setIds, dispose };
  });
  try {
    const first = pages();
    expect(first).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    setIds(['a', 'd', 'c', 'e', 'b']);
    flush();
    expect(pages()).toBe(first);
    setIds(['a', 'd', 'c', 'e', 'b', '0']);
    flush();
    const grown = pages();
    expect(grown[0]).toBe(first[0]);
    expect(grown[1]).toBe(first[1]);
    expect(grown[2]).toEqual(['0', 'e']);
    setIds(['b', 'c', 'd', '0', 'e', 'b']);
    flush();
    expect(pages()[0]).toBe(grown[1]);
    expect(pages()[1]).toBe(grown[2]);
    expect(pages()[2]).toEqual(['b']);
    setIds([]);
    flush();
    expect(pages()).toEqual([]);
  } finally {
    dispose();
  }
});
