import { expect, test } from 'bun:test';
import { createAppModeration } from '@product/moderation-shared/policy';
import { markWritten } from '@product/moderation-shared/user-written';
import type { UserSearchResult } from '@product/user-search-shared/user-search-types';
import { createRoot, createSignal, flush, onCleanup } from 'solid-js';
import { createProfileChoices } from '../src/use-known-user-profiles';
import { useRankedProfiles } from '../src/use-ranked-profiles';
import { createPickerSession } from '../src/use-user-search';

const rows = Array.from({ length: 200 }, (_, i) => ({
  id: 'user-' + i,
  username: markWritten('username', 'player_' + i),
  avatar_config: 'portrait-' + i,
}));
const policy = createAppModeration([
  { kind: 'username', name: 'player_10', sinceMs: 1 },
]);

test('the picker replaces the current ranking when rows, typed text or team rules change', () => {
  const [query, change] = createSignal('');
  const [rules, update] = createSignal(createAppModeration([]));
  const [list, replace] = createSignal(rows.slice(0, 10));
  const { ranked, dispose } = createRoot((dispose) => ({
    ranked: useRankedProfiles(list, query, rules, 20),
    dispose,
  }));
  try {
    flush();
    expect(ranked.profiles()).toHaveLength(10);
    replace(rows);
    change('player_10');
    flush();
    expect(ranked.profiles()[0]?.userId).toBe('user-10');
    update(policy);
    flush();
    expect(ranked.profiles()).toHaveLength(20);
    expect(ranked.profiles().some((row) => row.userId === 'user-10')).toBe(
      false
    );
    replace(rows.slice(0, 5));
    flush();
    expect(
      ranked
        .profiles()
        .every((row) =>
          rows.slice(0, 5).some((person) => person.id === row.userId)
        )
    ).toBe(true);
    expect(ranked.isLoading()).toBe(false);
  } finally {
    dispose();
  }
});

test('the same people under new objects keep their ranking', () => {
  const [list, replace] = createSignal(rows);
  const { ranked, dispose } = createRoot((dispose) => ({
    ranked: useRankedProfiles(
      list,
      () => 'player_1',
      () => policy,
      20
    ),
    dispose,
  }));
  try {
    flush();
    expect(ranked.isLoading()).toBe(false);
    replace(rows.map((row) => ({ ...row })));
    flush();
    expect(ranked.isLoading()).toBe(false);
    expect(ranked.profiles()[0]?.userId).toBe('user-1');
  } finally {
    dispose();
  }
});

test('only the current settled picker search owns a ranking and its subscriptions', () => {
  const [open, toggle] = createSignal(false);
  const [query, type] = createSignal('');
  const [debounced, settle] = createSignal('');
  const started: string[] = [];
  const stopped: string[] = [];
  function start(text: () => string) {
    started.push(text());
    onCleanup(() => stopped.push(text()));
    return useRankedProfiles(
      () => rows,
      text,
      () => policy
    );
  }
  const { session, dispose } = createRoot((dispose) => ({
    session: createPickerSession(open, query, debounced, start),
    dispose,
  }));
  try {
    flush();
    expect(started).toEqual([]);
    toggle(true);
    flush();
    expect(session()?.matches()?.length).toBe(rows.length - 1);
    for (const text of ['p', 'pl', 'pla', 'player_1']) {
      type(text);
      flush();
      expect(session()).toBeUndefined();
    }
    expect(started).toEqual(['']);
    expect(stopped).toEqual(['']);
    settle('player_1');
    flush();
    expect(session()?.profiles()[0]?.userId).toBe('user-1');
    toggle(false);
    flush();
    type('');
    settle('');
    flush();
    expect(started).toEqual(['', 'player_1']);
    expect(stopped).toEqual(started);
  } finally {
    dispose();
  }
});

test('remote hits update local ranks and append new people without projecting the directory', () => {
  let portraits = 0;
  let ids = 0;
  const directory = rows.map((row) => ({
    get id() {
      ids++;
      return row.id;
    },
    username: row.username,
    get avatar_config() {
      portraits++;
      return row.avatar_config;
    },
  }));
  const [remote, setRemote] = createSignal<readonly UserSearchResult[]>([]);
  const [listed, setListed] = createSignal(new Set(['user-0']));
  const { choices, dispose } = createRoot((dispose) => {
    const ranked = useRankedProfiles(
      () => directory,
      () => '',
      () => policy
    );
    return {
      choices: createProfileChoices(ranked.matches, listed, remote),
      dispose,
    };
  });
  try {
    flush();
    expect(choices().length).toBe(rows.length - 2);
    expect(portraits).toBe(0);
    const fresh = {
      userId: 'user-1',
      username: markWritten('username', 'fresh'),
      avatarConfig: 'new',
    };
    ids = 0;
    setRemote([
      { ...fresh, userId: 'extra' },
      fresh,
      { ...fresh, userId: 'user-0' },
      { ...fresh, userId: 'extra', avatarConfig: null },
    ]);
    flush();
    expect(ids).toBe(0);
    expect(choices().length).toBe(rows.length - 1);
    expect(choices().at(0)).toEqual(fresh);
    expect(choices().at(choices().length - 1)?.avatarConfig).toBeNull();
    expect(choices().at(choices().length)).toBeUndefined();
    expect(portraits).toBe(0);
    expect(choices().at(9)?.userId).toBe('user-11');
    expect(portraits).toBe(1);
    setListed(new Set(['user-1', 'extra']));
    flush();
    expect(choices().at(0)?.userId).toBe('user-0');
    expect(choices().length).toBe(rows.length - 2);
  } finally {
    dispose();
  }
});
