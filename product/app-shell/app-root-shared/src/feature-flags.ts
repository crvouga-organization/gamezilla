import {
  type FeatureFlagOverrides,
  parseFeatureFlagOverrides,
} from '@product/app-config-shared/feature-flags';
import type { ApiWorkerEnv } from './env';

export function readFeatureFlagOverrides(
  env: Pick<ApiWorkerEnv, 'FEATURE_FLAG_OVERRIDES'>
): FeatureFlagOverrides {
  return parseFeatureFlagOverrides(env.FEATURE_FLAG_OVERRIDES);
}
