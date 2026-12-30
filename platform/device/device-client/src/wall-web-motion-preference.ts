// @io-wall-ok platform

import type { MotionPreferencePort } from '@platform/device-shared/motion-preference';

export function wallWebMotionPreference(): MotionPreferencePort {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  return {
    reduced: () => query.matches,
    subscribe: (listener) => {
      const changed = () => listener(query.matches);
      query.addEventListener('change', changed);
      return () => query.removeEventListener('change', changed);
    },
  };
}
