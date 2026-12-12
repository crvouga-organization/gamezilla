import type { ResponsiveSurfaceProps } from './responsive-surface/index';
import type { LayoutMode } from './use-layout-mode';

export type SurfacePurpose =
  | 'decision'
  | 'denial'
  | 'commands'
  | 'history'
  | 'review'
  | 'setup'
  | 'activity'
  | 'settings'
  | 'details'
  | 'form';

type SurfacePlan = Pick<
  ResponsiveSurfaceProps,
  'presentation' | 'size' | 'height' | 'maxHeight' | 'kind'
>;
export const surfacePlan: Readonly<Record<SurfacePurpose, SurfacePlan>> = {
  decision: { presentation: 'modal' },
  denial: { presentation: 'modal', size: 'small', kind: 'alert' },
  commands: { size: 'small' },
  history: { size: 'small' },
  review: {
    presentation: 'modal',
    size: 'small',
    height: 'full',
    maxHeight: 760,
  },
  setup: { size: 'large', height: 'full' },
  activity: { height: 'stable' },
  settings: { size: 'large', height: 'stable' },
  details: { size: 'large' },
  form: { size: 'medium' },
};

export function surfaceEdge(
  presentation: ResponsiveSurfaceProps['presentation'],
  mode: LayoutMode
): 'side' | 'bottom' | undefined {
  if (presentation === 'modal') return undefined;
  return mode === 'wide' ? 'side' : 'bottom';
}

export type Consequence =
  | 'destructive'
  | 'change'
  | 'delete'
  | 'leave'
  | 'end-session';
export function confirmationPolicy(consequence: Consequence) {
  return {
    variant:
      consequence === 'change' || consequence === 'leave'
        ? 'default'
        : 'destructive',
    successCue:
      consequence === 'delete'
        ? 'delete'
        : consequence === 'leave' || consequence === 'end-session'
          ? 'space-left'
          : undefined,
  } as const;
}
