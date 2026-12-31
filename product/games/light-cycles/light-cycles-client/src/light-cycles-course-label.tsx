import { plural, t } from '@lingui/core/macro';
import type { CourseLayoutName } from '@product/light-cycles-shared/light-cycles-course';
import type { LightCyclesState } from '@product/light-cycles-shared/light-cycles-state';

export const LAYOUT_LABEL: Readonly<Record<CourseLayoutName, () => string>> = {
  islands: () => t`Islands`,
  switchbacks: () => t`Switchbacks`,
  vault: () => t`Vault`,
  labyrinth: () => t`Labyrinth`,
  portals: () => t`Warp Portals`,
  speedway: () => t`Speedway`,
  storm: () => t`Storm Zone`,
};

export function winsText(wins: number): string {
  return plural(wins, { one: '# win', other: '# wins' });
}

export function courseModifiers(state: LightCyclesState): string[] {
  const parts: string[] = [];
  if (state.torus) parts.push(t`Torus`);
  else if (state.gates) parts.push(t`Gates`);
  if (state.speed === 'hyper') parts.push(t`Hyper`);
  else if (state.speed === 'chill') parts.push(t`Chill`);
  if (state.trailLimit !== undefined) parts.push(t`Decaying`);
  return parts;
}

export function courseLabel(state: LightCyclesState): string {
  const parts = [
    t`${state.seats.length} riders`,
    state.overtime
      ? t`${winsText(state.targetScore)} · lead by two`
      : t`First to ${state.targetScore}`,
    t`${state.width}×${state.height}`,
  ];
  if (state.circuit) parts.push(t`Circuit`);
  if (state.arena)
    parts.push(
      state.arena === 'tour' ? t`Grand tour` : LAYOUT_LABEL[state.arena]()
    );
  parts.push(...courseModifiers(state));
  if (state.powers)
    parts.push(state.powers === 'overdrive' ? t`Overdrive` : t`Power-ups`);
  return parts.join(' · ');
}
