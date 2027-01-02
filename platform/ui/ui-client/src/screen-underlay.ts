// Underlay parallax shared by keep-alive panes and screen ghosts. Kept out of
// screen-ghost so the opening screen does not load the ghost controller.

const STACK_SCRIM_OPACITY = 0.14;
const MODAL_SCRIM_OPACITY = 0.24;
const MODAL_RECEDE_SCALE = 0.95;
const MODAL_RECEDE_Y_PX = 8;

export type GhostPresentation = 'stack' | 'modal';

export function underlayTransformFor(
  presentation: GhostPresentation,
  progress: number,
  sign: 1 | -1
): string {
  const clamped = Math.min(1, Math.max(0, progress));
  if (presentation === 'modal') {
    const scale = MODAL_RECEDE_SCALE + (1 - MODAL_RECEDE_SCALE) * clamped;
    const y = MODAL_RECEDE_Y_PX * (1 - clamped);
    return `translate3d(0, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)})`;
  }
  const pct = -24 * (1 - clamped) * sign;
  return `translate3d(${pct.toFixed(3)}%, 0, 0)`;
}

export function underlayScrimFor(
  presentation: GhostPresentation,
  progress: number
): string {
  const clamped = Math.min(1, Math.max(0, progress));
  const max =
    presentation === 'modal' ? MODAL_SCRIM_OPACITY : STACK_SCRIM_OPACITY;
  return String(Math.round(max * (1 - clamped) * 1000) / 1000);
}
