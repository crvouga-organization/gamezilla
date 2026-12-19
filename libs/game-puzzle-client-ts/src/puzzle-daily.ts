import type { PuzzleInteractionRow } from '@libs/game-puzzle-shared-ts/interaction-entities';
import {
  PUZZLE_CANDIDATE_LIMIT,
  type PuzzleCandidateRow,
} from '@libs/game-puzzle-shared-ts/next-puzzle-selection';
import { inPuzzleNamespace } from '@libs/game-puzzle-shared-ts/puzzle-namespace';
import { useClock, useTimers } from '@pkgs/clock-client-ts/solid';
import { asKeyword } from '@pkgs/keyword-shared-ts/keyword';
import { createKvState } from '@pkgs/kv-root-client-ts/solid';
import { jsonKvCodec } from '@pkgs/kv-root-shared-ts/kv-state-codec';
import {
  type Accessor,
  createEffect,
  createMemo,
  createSignal,
} from 'solid-js';

const DAY = 86_400_000;
type Choice = { owner: string; day: number; id: string };

function isChoice(value: unknown): value is Choice {
  return (
    !!value &&
    typeof value === 'object' &&
    'owner' in value &&
    typeof value.owner === 'string' &&
    'id' in value &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    'day' in value &&
    Number.isSafeInteger(value.day)
  );
}

const codec = jsonKvCodec(
  asKeyword('puzzles.daily/choices'),
  (value): value is Choice[] => Array.isArray(value) && value.every(isChoice)
);

export function selectDaily(
  day: number,
  recent: readonly Choice[],
  unseen: readonly PuzzleCandidateRow[],
  all: readonly PuzzleCandidateRow[]
): string | null {
  const last = new Map(recent.map((row) => [row.id, row.day]));
  let oldest = Infinity;
  let picked = null;
  for (const pool of [unseen, all]) {
    for (let i = 0; i < pool.length; i++) {
      const row = pool[(day + i) % pool.length];
      if (!row) continue;
      const previous = last.get(row.id);
      if (previous === undefined) return row.id;
      if (previous < oldest) {
        oldest = previous;
        picked = row.id;
      }
    }
  }
  return picked;
}

export function dailyResult(
  choice: Choice,
  rows: readonly Pick<PuzzleInteractionRow, 'kind' | 'at' | 'puzzleId'>[]
) {
  let missed = false;
  for (const row of rows) {
    if (
      row.puzzleId !== choice.id ||
      Math.floor(Date.parse(row.at) / DAY) !== choice.day
    )
      continue;
    if (row.kind === 'solved') return 'solved';
    if (row.kind === 'failed' || row.kind === 'abandoned') missed = true;
  }
  return missed ? 'missed' : 'new';
}

export function useDailyChoice(owner: Accessor<string>, namespace: string) {
  const clock = useClock();
  const timers = useTimers();
  const [ready, setReady] = createSignal(false);
  const [history, write] = createKvState<Choice[]>({
    key: asKeyword('puzzles.daily/choices-v1'),
    default: [],
    codec,
    onHydrated: () => setReady(true),
  });
  const today = () => Math.floor(clock.now() / DAY);
  const [day, setDay] = createSignal(today());
  createEffect(day, (n) => {
    const handle = timers.setTimeout(
      () => setDay(today()),
      Math.max(1, (n + 1) * DAY - clock.now())
    );
    return () => timers.clearTimeout(handle);
  });
  const current = createMemo(() =>
    history().find(
      (row) =>
        row.owner === owner() &&
        row.day === day() &&
        inPuzzleNamespace(row.id, namespace)
    )
  );
  return {
    current,
    ready: () => ready() && owner().length > 0,
    choose(
      unseen: readonly PuzzleCandidateRow[],
      all: readonly PuzzleCandidateRow[]
    ) {
      if (!ready() || !owner() || current()) return;
      const recent = history().filter(
        (row) => row.day >= day() - PUZZLE_CANDIDATE_LIMIT && row.day <= day()
      );
      const id = selectDaily(
        day(),
        recent.filter((row) => row.owner === owner()),
        unseen,
        all
      );
      if (id) write([...recent, { day: day(), owner: owner(), id }]);
    },
  };
}
