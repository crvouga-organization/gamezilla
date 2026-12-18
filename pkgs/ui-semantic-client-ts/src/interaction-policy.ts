import type { UiCueChoice } from '@pkgs/ui-root-client-ts/theme-context';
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

export function compareTogether(purpose: ChoicePurpose, count: number) {
  return (
    count > 0 && count <= 4 && (purpose === 'preference' || purpose === 'sort')
  );
}

import type { ResponsiveSurfaceProps } from '@pkgs/ui-root-client-ts/responsive-surface';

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
  | 'form';

type SurfacePlan = Pick<
  ResponsiveSurfaceProps,
  'presentation' | 'size' | 'height' | 'maxHeight' | 'kind'
>;
export const surfacePlan: Readonly<Record<SurfacePurpose, SurfacePlan>> = {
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
  form: { size: 'medium' },
};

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
      consequence === 'delete' || consequence === 'destructive'
        ? 'delete'
        : consequence === 'leave' || consequence === 'end-session'
          ? 'space-left'
          : undefined,
  } as const;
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
  if (command.intent === 'copy-seed') return 'copy';
  if (DESTRUCTIVE_COMMANDS.has(command.intent)) return 'press-destructive';
  return undefined;
}

export function resolveActionCue(
  explicitCue: UiCueChoice | undefined,
  sourceCue: UiCueChoice | undefined,
  task: string | undefined
): UiCueChoice | undefined {
  if (explicitCue !== undefined) return explicitCue;
  if (sourceCue !== undefined) return sourceCue;
  return task === 'copy' ? 'copy' : undefined;
}
