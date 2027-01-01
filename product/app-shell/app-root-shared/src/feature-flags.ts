import {
  FEATURE_FLAGS,
  type FeatureFlagDefinition,
  type FeatureFlagOverrides,
  isFeatureFlagEnabled,
  parseFeatureFlagOverrides,
} from '@product/app-config-shared/feature-flags';
import type { ApiWorkerEnv } from './env';

export const MUX_SESSION_WS_FLAG = 'mux_session_ws';

export type FeatureFlagRegistry = Readonly<
  Record<string, FeatureFlagDefinition>
>;

export type MuxSubject = {
  readonly accountId?: string | null;
  readonly actorId?: string | null;
};

export function readFeatureFlagOverrides(
  env: Pick<ApiWorkerEnv, 'FEATURE_FLAG_OVERRIDES'>
): FeatureFlagOverrides {
  return parseFeatureFlagOverrides(env.FEATURE_FLAG_OVERRIDES);
}

export function resolveMuxSubjectId(subject: MuxSubject): string | null {
  const accountId = subject.accountId?.trim() ?? '';
  if (accountId.length > 0) return accountId;
  const actorId = subject.actorId?.trim() ?? '';
  return actorId.length > 0 ? actorId : null;
}

export function isMuxFlagKilled(
  overrides: FeatureFlagOverrides,
  registry: FeatureFlagRegistry = FEATURE_FLAGS
): boolean {
  const flag = registry[MUX_SESSION_WS_FLAG];
  return (
    flag === undefined ||
    flag.killed ||
    overrides[MUX_SESSION_WS_FLAG] === false
  );
}

export function isMuxEnabledForSubject(
  subject: MuxSubject | null,
  overrides: FeatureFlagOverrides,
  registry: FeatureFlagRegistry = FEATURE_FLAGS
): boolean {
  if (subject === null) return false;
  const subjectId = resolveMuxSubjectId(subject);
  if (subjectId === null) return false;
  return isFeatureFlagEnabled(
    MUX_SESSION_WS_FLAG,
    { subjectId, overrides },
    registry
  );
}
