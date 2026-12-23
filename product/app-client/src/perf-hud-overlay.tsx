import { PerformanceMonitor } from '@platform/ui-semantic-client/semantic-session';
import type { JSX } from '@solidjs/web';
import { usePerfHudPreference } from './perf-hud-preference';
import { createPerfSnapshot } from './perf-sampler-context';

export function PerfHudOverlay(): JSX.Element {
  const { enabled, setEnabled } = usePerfHudPreference();
  const snap = createPerfSnapshot(enabled);
  return (
    <PerformanceMonitor
      visible={enabled()}
      snap={snap()}
      onHide={() => setEnabled(false)}
    />
  );
}
