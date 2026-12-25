import type { ProfileName } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import { profileNamed } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import type { ExplorationState } from '@libs/exploratory-testing-harness-ts/exploration-state';
import {
  findWorkspaceRoot,
  readWorkspaces,
  workspaceCategory,
  workspaceOwner,
  workspaceTier,
} from '@pkgs/fs-server-ts/workspaces';

const HOUR_MS = 3_600_000;
const DEEP_EVERY_MS = 24 * HOUR_MS;
const COMPARE_AFTER_CHANGE_MS = 6 * HOUR_MS;
const repoRoot = findWorkspaceRoot(import.meta.dirname);
const ownerOf = workspaceOwner(readWorkspaces(repoRoot), repoRoot);

function adapter(path: string): boolean {
  const owner = ownerOf(path);
  if (owner === undefined) return false;
  const category = workspaceCategory(owner);
  return (
    (workspaceTier(owner) === 'platform' &&
      (category === 'client' || category === 'server') &&
      path.startsWith(owner.path + '/src/')) ||
    (owner.name === '@apps/product-ts' &&
      path.startsWith(owner.path + '/scripts/'))
  );
}

export const AUTOMATIC = 'auto';

export const MINUTES: Readonly<Record<ProfileName, number>> = {
  quick: 5,
  standard: 25,
  deep: 50,
};

export function plannedProfile(
  requested: string,
  state: ExplorationState | null,
  now: number
): ProfileName {
  if (requested !== AUTOMATIC) return profileNamed(requested);
  if (state === null) return 'standard';
  const { recent, since } = state.history;
  const lastDeep = recent.findLast(({ profile }) => profile === 'deep');
  const waited = now - Date.parse(lastDeep?.startedAt ?? since);
  return waited < DEEP_EVERY_MS ? 'standard' : 'deep';
}

export function comparesFidelities(
  profile: ProfileName,
  state: ExplorationState | null,
  {
    changed,
    now,
  }: { readonly changed: readonly string[]; readonly now: number }
): boolean {
  if (profile === 'deep') return true;
  if (state === null || profile === 'quick') return false;
  const last = state.history.recent.findLast(
    ({ comparisons }) => Object.keys(comparisons).length > 0
  );
  if (last === undefined) return true;
  const waited = now - Date.parse(last.startedAt);
  return waited >= COMPARE_AFTER_CHANGE_MS && changed.some(adapter);
}
