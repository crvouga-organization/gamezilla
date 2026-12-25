import type { Scenario } from './contracts';
import type { WalkthroughRepository } from './repository';

export function affects(
  repository: WalkthroughRepository,
  s: Scenario,
  path: string
) {
  if (
    /^(docs|audits|\.github)\/|\.md$/.test(path) ||
    repository.isReviewFile(path)
  )
    return false;
  const features = repository.features(path);
  return !features || features.some((feature) => s.features.includes(feature));
}
