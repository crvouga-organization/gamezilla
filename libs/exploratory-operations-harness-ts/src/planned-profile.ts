import type { ProfileName } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import { profileNamed } from '@libs/exploratory-testing-harness-ts/exploration-profiles';
import type { ExplorationState } from '@libs/exploratory-testing-harness-ts/exploration-state';

const DEEP_EVERY_MS = 24 * 3_600_000;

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
