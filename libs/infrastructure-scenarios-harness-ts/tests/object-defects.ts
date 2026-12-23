import type { KnownDefect } from '@pkgs/exploratory-testing-shared-ts/exploratory-suite';
import type { ObjectStore } from '@pkgs/object-store-root-shared-ts/interface';
import { OBJECT_TARGET, objectTarget } from '../src/object-target';
import type { ObjectParts } from '../src/object-world';
import { USERS } from '../src/object-world';

type Change = (
  store: ObjectStore,
  all: readonly ObjectStore[]
) => Partial<ObjectStore>;

function changed(
  isConcerned: (user: (typeof USERS)[number]) => boolean,
  change: Change
): ObjectParts {
  return {
    storeOf: (store, at, all) => {
      const user = USERS[at];
      if (user === undefined || !isConcerned(user)) return store;
      return {
        get: (key) => store.get(key),
        put: (key, bytes, type) => store.put(key, bytes, type),
        head: (key) => store.head(key),
        delete: (key) => store.delete(key),
        deleteMany: (keys) => store.deleteMany(keys),
        getUri: (key) => store.getUri(key),
        listKeys: (prefix) => store.listKeys(prefix),
        withPrefix: (prefix) => store.withPrefix(prefix),
        ...change(store, all),
      };
    },
  };
}

const everybody = (): boolean => true;
const isDirect = ({ isCached }: { readonly isCached: boolean }): boolean =>
  !isCached;

const looksInTheNextFolder = changed(everybody, (store, [other]) => ({
  get: async (key) => (await store.get(key)) ?? (await other?.get(key)) ?? null,
}));

const asksForTypeAndBytesApart = changed(isDirect, (store) => ({
  get: async (key) => {
    const described = await store.get(key);
    const found = await store.get(key);
    if (described === null || found === null) return found;
    return { ...found, contentType: described.contentType };
  },
}));

const takesAFailureForNothing = changed(isDirect, (store) => ({
  get: (key) => store.get(key).catch(() => null),
}));

const keepsItsOwnListOfNames = changed(isDirect, (store) => {
  const names = new Set<string>();
  return {
    put: async (key, bytes, type) => {
      await store.put(key, bytes, type);
      names.add(key);
    },
    listKeys: async () => [...names].sort(),
  };
});

const writesPastItsCache = changed(
  ({ isCached }) => isCached,
  (_store, [behind]) => ({
    put: async (key, bytes, type) => behind?.put(key, bytes, type),
  })
);

const refusesASecondWriter = changed(everybody, (store) => {
  const busy = new Set<string>();
  return {
    put: async (key, bytes, type) => {
      if (busy.has(key)) throw new Error(`${key} is being written`);
      busy.add(key);
      await store.put(key, bytes, type).finally(() => busy.delete(key));
    },
  };
});

const keepsItsPlaceAfterAFailure = changed(everybody, (store) => {
  const line = { last: Promise.resolve() };
  return {
    put: async (key, bytes, type) => {
      const turn = Promise.withResolvers<void>();
      const before = line.last;
      line.last = turn.promise;
      await before;
      await store.put(key, bytes, type);
      turn.resolve();
    },
  };
});

const defect = (
  name: string,
  breaks: string,
  parts: ObjectParts
): KnownDefect => ({
  name,
  breaks: `objects.${breaks}`,
  faulty: objectTarget(`infrastructure/objects@${name}`, parts),
  correct: OBJECT_TARGET,
});

export const OBJECT_DEFECTS: readonly KnownDefect[] = [
  defect(
    'looks-in-the-next-folder',
    'folders-stay-apart',
    looksInTheNextFolder
  ),
  defect(
    'asks-for-type-and-bytes-apart',
    'an-answer-is-one-whole-version',
    asksForTypeAndBytesApart
  ),
  defect(
    'takes-a-failure-for-nothing',
    'a-name-answers-its-newest-version',
    takesAFailureForNothing
  ),
  defect(
    'keeps-its-own-list-of-names',
    'a-listing-names-what-is-there',
    keepsItsOwnListOfNames
  ),
  defect(
    'writes-past-its-cache',
    'a-cache-shows-its-own-writes',
    writesPastItsCache
  ),
  defect(
    'refuses-a-second-writer',
    'a-request-fails-only-with-the-store',
    refusesASecondWriter
  ),
  defect(
    'keeps-its-place-after-a-failure',
    'a-failure-blocks-nobody',
    keepsItsPlaceAfterAFailure
  ),
];
