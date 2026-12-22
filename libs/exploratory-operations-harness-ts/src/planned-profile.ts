import type { ProfileName } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import { profileNamed } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import type { ExplorationState } from '@libs/exploratory-testing-harness-ts/exploration-state';

const HOUR_MS = 3_600_000;
const DEEP_EVERY_MS = 24 * HOUR_MS;
const COMPARE_AFTER_CHANGE_MS = 6 * HOUR_MS;
const ADAPTER =
  /^(?:pkgs\/[^/]+-(?:client|server)-ts\/src|apps\/product-ts\/scripts)\//;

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
  const { recent, since } = state.history;
  const last = recent.findLast(
    ({ comparisons }) => Object.keys(comparisons).length > 0
  );
  const waited = now - Date.parse(last?.startedAt ?? since);
  return (
    waited >= COMPARE_AFTER_CHANGE_MS &&
    changed.some((path) => ADAPTER.test(path))
  );
}
