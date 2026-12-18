export const PERCEPTUAL_VOLUME_EXPONENT = 2;

export function clampUnitVolume(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function perceptualVolumeGain(level: number): number {
  const clamped = clampUnitVolume(level);
  if (clamped <= 0) return 0;
  if (clamped >= 1) return 1;
  return clamped ** PERCEPTUAL_VOLUME_EXPONENT;
}

export function linearGainToDecibels(gain: number): number {
  if (!Number.isFinite(gain) || gain <= 1e-6) return -120;
  return Math.round(20 * Math.log10(gain) * 10) / 10;
}

export function decibelsToLinearGain(decibels: number): number {
  if (!Number.isFinite(decibels) || decibels <= -120) return 0;
  return 10 ** (decibels / 20);
}
