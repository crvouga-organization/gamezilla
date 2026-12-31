export const EVEN_TIMING = {
  medianMs: 2_000,
  spreadPermille: 250,
  quickPermille: 50,
} as const;

export type MatchTiming = {
  readonly medianMs: number;
  readonly spreadPermille: number;
  readonly quickPermille: number;
};

export function looksEvenlyTimed(times: MatchTiming): boolean {
  return (
    times.medianMs >= EVEN_TIMING.medianMs &&
    times.spreadPermille <= EVEN_TIMING.spreadPermille &&
    times.quickPermille <= EVEN_TIMING.quickPermille
  );
}
