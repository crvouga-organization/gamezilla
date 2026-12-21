type PuzzlePlayStatus =
  | 'idle'
  | 'solving'
  | 'wrong'
  | 'solved'
  | 'revealed'
  | 'skipped'
  | 'invalid';

export type ActionBarSolveStatus = 'loading' | PuzzlePlayStatus;
export type ActionBarHintStage = 'none' | 'highlight' | 'solution';

export type PuzzleActionBarPlanInput = {
  status: ActionBarSolveStatus;
  hintStage: ActionBarHintStage;
  canGoForward: boolean;
};

export type PuzzleActionBarSlot =
  | {
      id: 'hint';
      type: 'action';
      hintLabel: 'hint' | 'solution';
      disabled: boolean;
    }
  | {
      id: 'solution';
      type: 'action';
      disabled: boolean;
    }
  | {
      id: 'skip';
      type: 'action';
      disabled: boolean;
    }
  | {
      id: 'retry';
      type: 'action';
      disabled: boolean;
    }
  | {
      id: 'retry';
      type: 'button';
      intent: 'danger';
    }
  | {
      id: 'next';
      type: 'button';
      intent: 'primary';
    };

function hintSlot(
  p: PuzzleActionBarPlanInput
): Extract<PuzzleActionBarSlot, { id: 'hint' }> {
  const baseDisabled = p.status !== 'solving' || p.canGoForward;
  return {
    id: 'hint',
    type: 'action',
    hintLabel: p.hintStage === 'none' ? 'hint' : 'solution',
    disabled: baseDisabled,
  };
}

function skipSlot(disabled: boolean): PuzzleActionBarSlot {
  return { id: 'skip', type: 'action', disabled };
}

function solvingSlots(p: PuzzleActionBarPlanInput): PuzzleActionBarSlot[] {
  return [hintSlot(p), skipSlot(p.status === 'loading')];
}

function wrongSlots(): PuzzleActionBarSlot[] {
  return [
    { id: 'solution', type: 'action', disabled: false },
    {
      id: 'retry',
      type: 'button',
      intent: 'danger',
    },
    skipSlot(false),
  ];
}

function overSlots(): PuzzleActionBarSlot[] {
  return [
    { id: 'next', type: 'button', intent: 'primary' },
    { id: 'retry', type: 'action', disabled: false },
  ];
}

export function buildPuzzleActionBarPlan(
  p: PuzzleActionBarPlanInput
): PuzzleActionBarSlot[] {
  if (p.status === 'wrong') return wrongSlots();
  if (
    p.status === 'revealed' ||
    p.status === 'solved' ||
    p.status === 'skipped'
  )
    return overSlots();
  return solvingSlots(p);
}

export function reviewPlan(status: ActionBarSolveStatus, failed: boolean) {
  const attempts =
    status === 'solved' || status === 'skipped' || status === 'revealed';
  const retry = attempts || status === 'wrong';
  return { next: attempts, retry, repeatFirst: failed && retry };
}

export function instructionPlan(
  subject: 'lesson' | 'puzzle',
  mode: 'compact' | 'wide'
) {
  return {
    lines: subject === 'lesson' ? 4 : 3,
    reserve: subject === 'puzzle' || mode === 'compact',
  };
}

export function assessmentPlan(
  purpose: 'summary' | 'report',
  completed: number,
  total: number
) {
  return {
    grades: purpose === 'summary' ? ('key' as const) : ('all' as const),
    fraction: total > 0 ? Math.min(1, Math.max(0, completed / total)) : 1,
  };
}

export function puzzlePlan(facts: {
  supportsMoveBrowsing: boolean;
  task: 'attempt' | 'correction' | 'result';
}) {
  return {
    measure: facts.supportsMoveBrowsing ? 'width' : 'fit',
    reveal: facts.task === 'correction',
  } as const;
}

export type BarCommandId =
  | 'hint'
  | 'solution'
  | 'retry'
  | 'next'
  | 'skip'
  | 'latest'
  | 'start'
  | 'back'
  | 'forward'
  | 'end'
  | 'share';

const COMMAND_RANK: Readonly<Record<BarCommandId, number>> = {
  hint: 0,
  solution: 0,
  retry: 0,
  next: 0,
  skip: 1,
  latest: 2,
  back: 3,
  forward: 3,
  start: 4,
  end: 4,
  share: 5,
};

const BUTTON_STEP = 64;
const BAR_INSET = 8;
const PRIMARY_GAP = 4;
const ROW_SHARE_BESIDE_PRIMARY = 0.68;

function slotsIn(row: number): number {
  return Math.max(1, Math.floor((row + PRIMARY_GAP) / BUTTON_STEP));
}

export function rowSlotsAlone(stageWidth: number): number {
  if (stageWidth <= 0) return Number.POSITIVE_INFINITY;
  return slotsIn(stageWidth - BAR_INSET);
}

export function rowSlotsBesidePrimary(stageWidth: number): number {
  if (stageWidth <= 0) return Number.POSITIVE_INFINITY;
  const bar = stageWidth - BAR_INSET;
  return slotsIn((bar - PRIMARY_GAP) * ROW_SHARE_BESIDE_PRIMARY);
}

function rankOf(id: BarCommandId): number {
  return COMMAND_RANK[id];
}

export function fitBarCommands(
  ids: readonly BarCommandId[],
  slots: number
): { direct: BarCommandId[]; more: BarCommandId[] } {
  if (ids.length <= slots) return { direct: [...ids], more: [] };
  const ranks = [...new Set(ids.map(rankOf))].sort((a, b) => a - b);
  const kept = new Set<BarCommandId>();
  let room = slots - 1;
  for (const rank of ranks) {
    const tier = ids.filter((id) => rankOf(id) === rank);
    if (tier.length > room) break;
    for (const id of tier) kept.add(id);
    room -= tier.length;
  }
  return {
    direct: ids.filter((id) => kept.has(id)),
    more: ids.filter((id) => !kept.has(id)),
  };
}
