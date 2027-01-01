import { t } from '@lingui/core/macro';

export function recordedMoveLabel(label: string, heading?: string): string {
  return heading && /^\d+$/.test(label) ? `${heading} ${label}` : label;
}

export function moveName(
  ply: number,
  label: string,
  heading: string | undefined,
  side: string | undefined
): string {
  const move = recordedMoveLabel(label, heading?.toLowerCase());
  return side === undefined
    ? t`Move ${ply} · ${move}`
    : t`Move ${ply} · ${move}, ${side}`;
}
