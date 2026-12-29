import { t } from '@lingui/core/macro';

export function pointsText(points: number): string {
  return points === 1 ? t`1 point` : t`${points} points`;
}

export function tilesText(tiles: number): string {
  return tiles === 1 ? t`1 tile` : t`${tiles} tiles`;
}
