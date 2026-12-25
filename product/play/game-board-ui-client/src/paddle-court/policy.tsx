import { t } from '@lingui/core/macro';
import type { LayoutMode } from '@pkgs/ui-root-client-ts/layout-props';

export function paddlePlan(
  mode: LayoutMode,
  portrait: boolean,
  countdown: boolean
) {
  return {
    scoreline: mode === 'compact' && portrait,
    hint: mode === 'compact' && countdown,
  };
}

export function sharedInstruction(
  assignment: 'shared' | 'independent',
  mode: LayoutMode
): string | null {
  if (assignment === 'independent') return null;
  return mode === 'wide'
    ? t`Each player moves their own paddle: W and S the left, the arrow keys the right.`
    : t`Each player drags their own paddle up and down.`;
}

const REACH: Readonly<Record<string, number>> = {
  normal: 1,
  high: 1.3,
  highest: 1.6,
};

export function reachedTarget(
  target: number,
  sensitivity: string,
  anchor = 0.5
): number {
  const gain = REACH[sensitivity] ?? 1;
  return Math.max(0, Math.min(1, anchor + (target - anchor) * gain));
}
