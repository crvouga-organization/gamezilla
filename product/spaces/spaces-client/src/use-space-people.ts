import { useFrameWork } from '@platform/clock-client/display-refresh';
import { useOptionalTimers } from '@platform/clock-client/solid';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { runFrameSlices } from '@platform/clock-shared/frame-work';
import sql, { join } from '@platform/sql-shared/sql';
import {
  createIdPages,
  createQuery,
} from '@platform/sync-engine-client/create-query';
import { useModeration } from '@product/moderation-client/moderation-context';
import { usernameText } from '@product/moderation-shared/display';
import type { AppModeration } from '@product/moderation-shared/policy';
import { writtenText } from '@product/moderation-shared/stored-text';
import { useProfileRow } from '@product/profile-client/public-use-profile-row';
import {
  type ProfileRow,
  profileRowByIdSql,
} from '@product/profile-shared/profile-row-sql';
import {
  type Accessor,
  createMemo,
  createSignal,
  mapArray,
  untrack,
} from 'solid-js';
import type { SpacePerson } from './space-person-view';

type PersonRow = Pick<
  ProfileRow,
  'id' | 'username' | 'avatar_config' | 'account_kind'
>;
const PAGE_SIZE = 128;

function displayName(
  moderation: AppModeration,
  id: string,
  name: ProfileRow['username'] | undefined
) {
  return usernameText(moderation, writtenText('username', name), id);
}

function person(
  id: string,
  row: PersonRow | undefined,
  moderation: AppModeration
): SpacePerson {
  return {
    id,
    name: displayName(moderation, id, row?.username),
    avatarConfig:
      typeof row?.avatar_config === 'string' ? row.avatar_config : null,
    bot: row?.account_kind === 'synthetic',
  };
}

export function useSpacePerson(
  profileId: Accessor<string | null>,
  profile = useProfileRow(profileId)
): Accessor<SpacePerson | null> {
  const moderation = useModeration();
  return createMemo(() => {
    const current = profileId();
    if (current === null || current.length === 0 || profile.isLoading())
      return null;
    return person(current, profile.row() ?? undefined, moderation());
  });
}

function usePeoplePage(ids: readonly string[]) {
  const moderation = useModeration();
  const query = createQuery<PersonRow>(() =>
    ids.length === 1
      ? profileRowByIdSql(ids[0] ?? '')
      : sql<PersonRow>`SELECT id, username, avatar_config, account_kind FROM profile
        WHERE id IN (${join(ids)}) AND deleted_at IS NULL`
  );
  return createMemo<ReadonlyMap<string, SpacePerson>>((previous) => {
    const result = new Map<string, SpacePerson>();
    if (query.isLoading()) return result;
    const rows = new Map(query.rows().map((row) => [row.id, row]));
    const rules = moderation();
    for (const id of ids) {
      const value = person(id, rows.get(id), rules);
      const old = previous?.get(id);
      result.set(
        id,
        old &&
          old.name === value.name &&
          old.avatarConfig === value.avatarConfig &&
          old.bot === value.bot
          ? old
          : value
      );
    }
    return result;
  });
}

function useNamesPage(ids: readonly string[]) {
  const moderation = useModeration();
  const query = createQuery(
    () =>
      sql<Pick<ProfileRow, 'id' | 'username'>>`SELECT id, username FROM profile
      WHERE id IN (${join(ids)}) AND deleted_at IS NULL`
  );
  return createMemo<ReadonlyMap<string, string>>(() => {
    const names = new Map<string, string>();
    if (query.isLoading()) return names;
    const rows = new Map(query.rows().map((row) => [row.id, row.username]));
    const rules = moderation();
    for (const id of ids) names.set(id, displayName(rules, id, rows.get(id)));
    return names;
  });
}

function openNamePages(all: ReturnType<typeof createIdPages>) {
  const work = useFrameWork();
  if (!work) return all;
  type Pages = ReturnType<typeof all>;
  const [opened, setOpened] = createSignal<{ pages: Pages; live: Pages }>();
  const opening = createMemo(() => {
    const pages = all();
    if (pages.length <= 2) return { pages, kept: pages };
    const known = new Set(untrack(opened)?.live);
    const kept = pages.filter((page) => known.has(page));
    return { pages, kept };
  });
  createSteadyEffect(opening, ({ pages, kept }) => {
    setOpened({ pages, live: kept });
    if (kept.length === pages.length) return;
    const known = new Set(kept);
    const pending = pages.filter((page) => !known.has(page));
    const controller = new AbortController();
    let count = 0;
    void runFrameSlices(work, controller.signal, () => {
      count += 2;
      const done = count >= pending.length;
      setOpened({
        pages,
        live: done ? pages : [...kept, ...pending.slice(0, count)],
      });
      return done;
    }).catch(() => {
      if (!controller.signal.aborted) setOpened({ pages, live: pages });
    });
    return () => controller.abort();
  });
  return createMemo(() => {
    const { pages, kept } = opening();
    const latest = opened();
    return latest?.pages === pages ? latest.live : kept;
  });
}

function waitForNames(
  pages: Accessor<readonly ReturnType<typeof useNamesPage>[]>
) {
  const timers = untrack(useOptionalTimers);
  const [expired, setExpired] = createSignal(false);
  const pending = createMemo(() => {
    const group = pages();
    if (group.length < 2) return undefined;
    return group.some((page) => !page().size) ? group : undefined;
  });
  createSteadyEffect(pending, (group) => {
    setExpired(false);
    if (!group || !timers) return;
    const timer = timers.setTimeout(() => setExpired(true), 250);
    return () => timers.clearTimeout(timer);
  });
  return () => pending() !== undefined && !expired();
}

export function useSpaceNames(
  ids: Accessor<readonly string[]>,
  delivery: 'progressive' | 'together' = 'progressive'
) {
  const all = createIdPages(ids, PAGE_SIZE);
  const opened = delivery === 'together' ? openNamePages(all) : all;
  const pages = mapArray(opened, useNamesPage);
  const waiting = delivery === 'together' ? waitForNames(pages) : undefined;
  const empty: readonly ReadonlyMap<string, string>[] = [];
  const groups = createMemo(() => {
    if (waiting?.() || opened().length < all().length) return empty;
    return pages().map((page) => page());
  });
  const combined = createMemo(
    () => {
      const names = new Map<string, string>();
      for (const group of groups())
        for (const [id, name] of group) names.set(id, name);
      return names;
    },
    { lazy: true }
  );
  return Object.assign(combined, { groups });
}

export function useSpacePeople(
  profileIds: Accessor<readonly string[]>
): Accessor<readonly SpacePerson[]> {
  const ids = createMemo(profileIds);
  const pages = createIdPages(ids, PAGE_SIZE);
  const people = mapArray(pages, usePeoplePage);
  return createMemo(() => {
    const index = new Map<string, SpacePerson>();
    for (const read of people()) {
      for (const [id, value] of read()) index.set(id, value);
    }
    const ordered: SpacePerson[] = [];
    for (const id of ids()) {
      const value = index.get(id);
      if (value) ordered.push(value);
    }
    return ordered;
  });
}
