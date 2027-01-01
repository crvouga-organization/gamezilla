import type { ActionCounts, MeasuredSide } from './infra-cost-actions';
import type { AssumptionValues } from './infra-cost-assumptions';

const PUZZLES_PER_VISIT = 5;
const DAYS_PER_MONTH = 30;

export function soloCounts(values: AssumptionValues) {
  const puzzleVisits = values.puzzles / PUZZLES_PER_VISIT;
  const openAfterPuzzles = Math.min(values.opens, puzzleVisits);
  return {
    openAfterGame: Math.max(0, values.opens - openAfterPuzzles),
    openAfterPuzzles,
    openSpace: values.spaces,
    stopSpace: values.spaces,
    botGame: values.botGames,
    puzzleFeed: puzzleVisits,
    puzzle: values.puzzles,
  };
}

export function allocateOpens(values: AssumptionValues) {
  const puzzleVisits = values.puzzles / PUZZLES_PER_VISIT;
  let remaining = values.opens;
  const take = (wanted: number): number => {
    const taken = Math.min(remaining, wanted);
    remaining -= taken;
    return taken;
  };
  const openAfterFriend = take(values.friendGames);
  const openAfterPlay = take(values.onlineMatches);
  const openAfterPuzzles = take(puzzleVisits);
  const openAfterGame = take(values.botGames);
  return {
    openAfterFriend,
    openAfterPlay,
    openAfterPuzzles,
    openAfterGame,
    openAgain: remaining,
  };
}

export function knownCounts(values: AssumptionValues) {
  return {
    ...soloCounts(values),
    ...allocateOpens(values),
    signIn: values.signIns,
    onlineMatch: values.onlineMatches,
    joinFriend: values.friendGames / 2,
    friendGame: values.friendGames,
  };
}

const ACCOUNT_ID_BYTES = 36;
const REPLAY_KEY_BYTES = 12;
const REPLAY_MONTH_BUCKETS = 14;
const PRUNED_RECEIPT_BYTES = 236 - 24;
const DEVICE_BUCKET_ID_BYTES = 44;
const ACCOUNT_BUCKET_ID_BYTES = 49;

export function receiptCount(counts: ActionCounts, side: MeasuredSide): number {
  if (side === 'before') return 0;
  return (
    3 * (counts.signIn ?? 0) +
    1.5 * (counts.onlineMatch ?? 0) +
    (counts.joinFriend ?? 0) +
    (counts.friendGame ?? 0) +
    2 * (counts.puzzleFeed ?? 0) +
    3 * (counts.puzzle ?? 0)
  );
}

export function replayMaintenance(receipts: number, monthsOfPlay: number) {
  const months = Math.min(monthsOfPlay, REPLAY_MONTH_BUCKETS);
  return {
    receipts,
    storedBytes:
      receipts *
      ((ACCOUNT_ID_BYTES * 7) / DAYS_PER_MONTH + 2 * REPLAY_KEY_BYTES * months),
    sentBytes:
      receipts *
      (PRUNED_RECEIPT_BYTES + DEVICE_BUCKET_ID_BYTES + ACCOUNT_BUCKET_ID_BYTES),
  };
}
