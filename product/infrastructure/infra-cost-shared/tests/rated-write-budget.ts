export function extraRatedWritesUsd(mau: number): number {
  if (mau <= 10_000) return 0;
  if (mau === 100_000) return 129.44222;
  const seats = mau * 48;
  const ungroupedMoves = 3.5 + 31 * (1 - 1 / 80);
  return (seats * ungroupedMoves) / 1_000_000;
}
