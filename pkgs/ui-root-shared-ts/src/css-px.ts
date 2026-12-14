import { spacing } from './scale.ts';

export const spacingScale = (steps: number): number => steps * spacing[1];

export function cssPx(value: number | string): string {
  if (typeof value === 'number') return value === 0 ? '0' : `${value}px`;
  return value;
}

export function cssGap(step: number): string {
  return cssPx(spacingScale(step));
}
