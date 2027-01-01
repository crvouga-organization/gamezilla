import type { SubManifest } from '@product/app-module-shared/manifest';

const ORDER = [
  'auth',
  'account-privacy',
  'profile',
  'client-config',
  'spaces',
  'friends',
  'notifications',
  'game-puzzle',
  'puzzle-catalogue',
  'game-session',
  'billing',
  'permissions',
  'observatory',
  'feedback',
] as const;

type AppRoster = {
  readonly [K in (typeof ORDER)[number]]: K extends
    | 'game-puzzle'
    | 'puzzle-catalogue'
    ? readonly SubManifest<K>[]
    : SubManifest<K>;
};

export function appRoster(entries: AppRoster): readonly SubManifest[] {
  return ORDER.flatMap((name): readonly SubManifest[] => {
    const entry = entries[name];
    return 'name' in entry ? [entry] : entry;
  });
}
