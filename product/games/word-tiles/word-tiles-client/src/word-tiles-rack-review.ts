import type { ReviewRequest } from '@platform/turn-game-shared/game-companion';
import { privateRacks } from '@product/word-tiles-shared/word-tiles-hidden';
import { decodePosition } from '@product/word-tiles-shared/word-tiles-position';
import { seatOf } from '@product/word-tiles-shared/word-tiles-ruleset';
export function reviewRacks(
  request: ReviewRequest
): ReadonlyMap<number, string> {
  const result = new Map<number, string>();
  if (!request.viewer || request.quick) return result;
  const seat = seatOf(request.viewer, 4);
  if (seat === null) return result;
  const racks = privateRacks(request.privateHand, seat);
  let remaining = racks.length;
  for (let i = request.moves.length - 1; i >= 0; i--) {
    const before = decodePosition(request.moves[i]?.before ?? '');
    if (before?.turn !== seat || before.pending) continue;
    const rack = racks[--remaining];
    if (rack !== undefined && rack.length === before.racks[seat])
      result.set(i + 1, rack);
  }
  return result;
}
