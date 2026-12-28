import type { UiCueChoice } from '@platform/ui-client/theme-context';
import { getBreakpoint } from '@platform/ui-shared/breakpoints';
import type { JSX } from '@solidjs/web';
import type { CommandIntent } from './action-policy';
import type { Tracking } from './structure-policy';
export type Named = (
  | { label: JSX.Element; accessibleName?: never }
  | { accessibleName: string; label?: never }
) & {
  disabled?: boolean | undefined;
  dataSet?: Tracking | undefined;
};

export type Value<T> = {
  value: T;
  change: (next: T) => void;
};

export type FieldMeaning =
  | 'text'
  | 'email'
  | 'link'
  | 'search'
  | 'number'
  | 'digits'
  | 'dimension'
  | 'username'
  | 'seed'
  | 'proper-name';

export function fieldPlan(meaning: FieldMeaning) {
  return {
    input:
      meaning === 'email' || meaning === 'number' || meaning === 'search'
        ? meaning
        : 'text',
    numeric: meaning === 'digits' || meaning === 'dimension',
    exact:
      meaning === 'search' ||
      meaning === 'username' ||
      meaning === 'seed' ||
      meaning === 'link',
    grouped: meaning === 'dimension',
  } as const;
}

export type ResponseMeaning = 'comment' | 'description' | 'report';

export const responsePlan = {
  comment: { count: true, grow: false, rows: 3 },
  description: { count: false, grow: false, rows: 3 },
  report: { count: false, grow: true, rows: 5 },
} as const satisfies Record<
  ResponseMeaning,
  { count: boolean; grow: boolean; rows: number }
>;

export type SelectionPurpose = 'answer' | 'resource' | 'coordinate';
export type ChoicePurpose = 'preference' | 'sort' | 'mode' | 'classification';

export function selectionPolicy(
  purpose: SelectionPurpose,
  count: number,
  lookup: boolean
) {
  return {
    searchable: lookup || count > 40,
    size: purpose === 'resource' ? 'sm' : 'md',
  } as const;
}

const LETTER_WIDTH = 7.5;

function textWidth(label: unknown): number {
  return typeof label === 'string'
    ? label.length * LETTER_WIDTH
    : Number.POSITIVE_INFINITY;
}

const SEGMENTS = { most: 4, row: 246, gap: 4, padding: 8 } as const;

export function compareTogether(
  purpose: ChoicePurpose,
  labels: readonly string[]
): boolean {
  const count = labels.length;
  if (purpose !== 'preference' && purpose !== 'sort') return false;
  if (count === 0 || count > SEGMENTS.most) return false;
  const room =
    (SEGMENTS.row - SEGMENTS.gap * (count - 1)) / count - SEGMENTS.padding;
  return labels.every((label) =>
    label.split(' ').every((word) => textWidth(word) <= room)
  );
}

import type { ResponsiveSurfaceProps } from '@platform/ui-client/responsive-surface';

export type SurfacePurpose =
  | 'decision'
  | 'credentials'
  | 'denial'
  | 'commands'
  | 'history'
  | 'review'
  | 'setup'
  | 'activity'
  | 'settings'
  | 'details'
  | 'groupedForm'
  | 'form';

type SurfacePlan = Pick<
  ResponsiveSurfaceProps,
  'presentation' | 'size' | 'height' | 'maxHeight' | 'kind'
>;
const surfacePlan: Readonly<Record<SurfacePurpose, SurfacePlan>> = {
  credentials: { presentation: 'modal' },
  decision: { presentation: 'modal' },
  denial: { presentation: 'modal', size: 'small', kind: 'alert' },
  commands: { size: 'small' },
  history: { size: 'small' },
  review: {
    presentation: 'modal',
    size: 'small',
    height: 'full',
    maxHeight: 760,
  },
  setup: { size: 'large', height: 'full' },
  activity: { height: 'stable' },
  settings: { size: 'large', height: 'stable' },
  details: { size: 'large' },
  groupedForm: { size: 'medium' },
  form: { size: 'medium' },
};

type Viewport = { width: number; height: number };

function panel(view: Viewport, content: 'help' | 'grouped' | 'directory') {
  if (content === 'help' && view.height >= 320) return 'modal';
  if (content === 'grouped' && getBreakpoint(view.width) === 'desktop')
    return 'modal';
  return 'responsive';
}

function list(view: Viewport, rows: number) {
  const listHeight = rows * 48;
  if (listHeight <= Math.min(288, view.height * 0.4)) return 'dropdown';
  const fitsDialog = listHeight + 96 <= view.height * 0.85;
  return panel(view, fitsDialog ? 'grouped' : 'directory');
}

type Answer = { readonly label: unknown; readonly marked?: boolean };

const CHIPS = {
  most: 6,
  rows: 2,
  row: 288,
  gap: 8,
  frame: 26,
  mark: 34,
} as const;

function chipRows(answers: readonly Answer[]): number {
  let rows = 1;
  let filled = 0;
  for (const { label, marked } of answers) {
    const width =
      CHIPS.frame + textWidth(label) + (marked === true ? CHIPS.mark : 0);
    if (width > CHIPS.row) return Number.POSITIVE_INFINITY;
    filled += (filled === 0 ? 0 : CHIPS.gap) + width;
    if (filled > CHIPS.row) {
      rows += 1;
      filled = width;
    }
  }
  return rows;
}

function choice(view: Viewport, answers: readonly Answer[]) {
  const count = answers.length;
  const together =
    count === 2 ||
    (count > 2 && count <= CHIPS.most && chipRows(answers) <= CHIPS.rows);
  return together ? 'inline' : list(view, count);
}

export const surfacePolicy = { defaults: surfacePlan, choice, list, panel };

export type Consequence =
  | 'destructive'
  | 'change'
  | 'delete'
  | 'leave'
  | 'end-session';
export function confirmationPolicy(consequence: Consequence) {
  return {
    variant: consequence === 'change' ? 'default' : 'destructive',
    successCue:
      consequence === 'delete'
        ? 'delete'
        : consequence === 'destructive'
          ? 'archive'
          : consequence === 'leave' || consequence === 'end-session'
            ? 'space-left'
            : undefined,
  } as const;
}

export type SuccessOutcome = 'acknowledge' | 'notify';
export function changeSuccessFeedback(
  outcome: SuccessOutcome | undefined
): 'modal' | 'toast' {
  return outcome === 'notify' ? 'toast' : 'modal';
}

export type ProgressScope = 'deadline' | 'task' | 'sequence' | 'item' | 'job';
export type ProgressState = 'active' | 'completed' | 'failed';
const progressTones = {
  active: 'tint',
  completed: 'success',
  failed: 'destructive',
} as const;

export function progressPlan(scope: ProgressScope, state: ProgressState) {
  return {
    size:
      scope === 'deadline' || scope === 'item'
        ? ('sm' as const)
        : ('md' as const),
    tone: progressTones[state],
    labelled: scope === 'job',
  };
}

const DESTRUCTIVE_COMMANDS: ReadonlySet<CommandIntent> = new Set<CommandIntent>(
  ['purge-snapshots', 'delete-cell', 'remove-attachment', 'remove-instance']
);

const COMMAND_CUES: Readonly<Partial<Record<CommandIntent, UiCueChoice>>> = {
  'copy-seed': 'copy',
  'undo-wall': 'back',
  'undo-round': 'back',
  'recall-tiles': 'cancel',
  'reload-snapshot': 'retry',
  'move-earlier': 'step-up',
  'move-later': 'step-down',
};

const ACTION_TASK_CUES: Readonly<Record<string, UiCueChoice>> = {
  copy: 'copy',
  cancel: 'cancel',
  back: 'back',
  return: 'back',
  'return-to-board': 'back',
  undo: 'back',
  'undo-move': 'back',
  previous: 'page-back',
  first: 'page-back',
  start: 'page-back',
  next: 'page-forward',
  forward: 'page-forward',
  end: 'page-forward',
  latest: 'page-forward',
  skip: 'page-forward',
  advance: 'page-forward',
  'next-puzzle': 'page-forward',
  'continue-lesson': 'page-forward',
  retry: 'retry',
  reload: 'retry',
  refresh: 'retry',
  restart: 'retry',
  'restart-attempt': 'retry',
  resign: 'press-destructive',
  stop: 'press-destructive',
  leave: 'press-destructive',
  clear: 'press-destructive',
};

export function commandCue(command: {
  readonly intent: CommandIntent;
  readonly movement?: 'start' | 'back' | 'forward' | 'end';
  readonly expanded?: boolean;
}): UiCueChoice | undefined {
  if (command.intent === 'history') {
    return command.movement === 'start' || command.movement === 'back'
      ? 'page-back'
      : 'page-forward';
  }
  if (command.intent === 'more-moves') {
    return command.expanded ? 'collapse' : 'expand';
  }
  if (DESTRUCTIVE_COMMANDS.has(command.intent)) return 'press-destructive';
  return COMMAND_CUES[command.intent];
}

export function resolveActionCue(
  explicitCue: UiCueChoice | undefined,
  sourceCue: UiCueChoice | undefined,
  task: string | undefined
): UiCueChoice | undefined {
  return (
    explicitCue ??
    sourceCue ??
    (task !== undefined ? ACTION_TASK_CUES[task] : undefined)
  );
}
