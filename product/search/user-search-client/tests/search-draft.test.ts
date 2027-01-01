import { expect, test } from 'bun:test';
import { createSearchDraft } from '@product/user-search-client/search-draft';
import { createRoot, createSignal, flush } from 'solid-js';

test('a guest draft stays editable after cancellation but is never submitted on sign-in, even with the same local ID', () => {
  const [canSearch, allowSearch] = createSignal(false);
  const { draft, dispose } = createRoot((dispose) => ({
    draft: createSearchDraft(() => 'alice', canSearch),
    dispose,
  }));
  const [query, edit] = draft;
  try {
    edit('bob');
    flush();
    expect(query()).toBe('bob');
    allowSearch(true);
    flush();
    expect(query()).toBe('');
    edit('bob');
    flush();
    expect(query()).toBe('bob');
    allowSearch(false);
    flush();
    expect(query()).toBe('');
  } finally {
    dispose();
  }
});

test('a draft belongs to the current person and never returns after a switch', () => {
  const [owner, switchTo] = createSignal('alice');
  const { draft, dispose } = createRoot((dispose) => ({
    draft: createSearchDraft(owner, () => true),
    dispose,
  }));
  const [query, edit] = draft;
  try {
    edit('  chess  ');
    flush();
    expect(query()).toBe('  chess  ');
    switchTo('bob');
    flush();
    expect(query()).toBe('');
    edit('ali');
    switchTo('alice');
    flush();
    expect(query()).toBe('');
  } finally {
    dispose();
  }
});
