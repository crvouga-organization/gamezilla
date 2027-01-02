import { assert } from '@platform/assert-shared/singleton';

const DEFAULT_FALLBACK_SPAN_PX = 240;
const RUBBER_BAND_DAMPING = 2.2;
const MIN_DISMISS_DURATION_MS = 120;
const MAX_DISMISS_DURATION_MS = 240;
const INSTANT_DISMISS_DURATION_MS = 110;
const MIN_DISMISS_SPEED_PX_PER_MS = 0.55;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function swipeRubberBandOffset(
  rawOffset: number,
  rubberBandPx = 0
): number {
  if (rawOffset >= 0) return rawOffset;
  if (rubberBandPx <= 0) return 0;
  const overshoot = -rawOffset;
  const denominator = overshoot + rubberBandPx * RUBBER_BAND_DAMPING;
  assert.positive(denominator, 'swipeRubberBandOffset denominator');
  return -((overshoot * rubberBandPx) / denominator);
}

export function swipeDismissDurationMs(
  offset: number,
  spanPx: number,
  velocityPxPerMs: number,
  fallbackSpanPx = DEFAULT_FALLBACK_SPAN_PX
): number {
  const effectiveSpan = spanPx > 0 ? spanPx : fallbackSpanPx;
  const remaining = Math.max(0, effectiveSpan - Math.max(0, offset));
  if (remaining <= 0) return INSTANT_DISMISS_DURATION_MS;
  const speed = Math.max(
    MIN_DISMISS_SPEED_PX_PER_MS,
    Math.abs(velocityPxPerMs)
  );
  assert.positive(speed, 'swipeDismissDurationMs speed');
  return Math.round(
    clamp(remaining / speed, MIN_DISMISS_DURATION_MS, MAX_DISMISS_DURATION_MS)
  );
}
