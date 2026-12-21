import type {
  ButtonIntent,
  ButtonVariant,
} from '@pkgs/ui-root-client-ts/button-face';
import type { ButtonSize } from '@pkgs/ui-root-client-ts/button-parts';
import type { IconGlyphProps } from '@pkgs/ui-root-client-ts/icon';
import type { IconButtonProps } from '@pkgs/ui-root-client-ts/icon-button';
import type { LayoutMode } from '@pkgs/ui-root-client-ts/layout-props';
import type { PressableProps } from '@pkgs/ui-root-client-ts/pressable';

type CommandTreatment = Pick<
  IconButtonProps,
  'size' | 'tooltip' | 'background' | 'tooltipFloating'
> & {
  glyph: NonNullable<IconGlyphProps['size']>;
};

const field = { size: 'lg', glyph: 'md', background: 'surface' } as const;
const inspector = { size: 'sm', glyph: 'sm' } as const;
const cell = { size: 'xs', glyph: 'xs', tooltip: 'hover' } as const;
const notebook = { ...cell, glyph: 'sm' } as const;
const commands = {
  destination: { size: 'lg', glyph: 'lg', tooltip: 'default' },
  history: { size: 'md', glyph: 'md' },
  'randomize-seed': field,
  'copy-seed': field,
  'undo-wall': { size: 'lg', glyph: 'md', tooltip: 'default' },
  'undo-round': { size: 'md', glyph: 'md', tooltip: 'default' },
  'take-control': { size: 'lg', glyph: 'lg' },
  'edit-move': {
    size: 'lg',
    glyph: 'md',
    background: 'surfaceElevated',
    tooltipFloating: true,
  },
  'shuffle-rack': {
    size: 'lg',
    glyph: 'md',
    background: 'surfaceElevated',
    tooltipFloating: true,
  },
  'recall-tiles': {
    size: 'lg',
    glyph: 'md',
    background: 'surfaceElevated',
    tooltipFloating: true,
  },
  'more-moves': {
    size: 'lg',
    glyph: 'md',
    background: 'surfaceElevated',
    tooltip: 'none',
  },
  'remove-attachment': { ...inspector, tooltip: 'none' },
  'save-snapshot': inspector,
  'reload-snapshot': inspector,
  'purge-snapshots': inspector,
  'find-command': inspector,
  'remove-instance': inspector,
  'insert-below': cell,
  'move-earlier': cell,
  'move-later': cell,
  'duplicate-cell': cell,
  'delete-cell': cell,
  'run-cell': cell,
  'run-notebook': notebook,
  'append-cell': notebook,
  'maximize-window': { size: 'xs', glyph: 'sm', tooltipFloating: true },
} as const satisfies Record<string, CommandTreatment>;

export type CommandIntent = keyof typeof commands;

export function commandPlan(
  intent: CommandIntent,
  state: 'reviewing' | 'current'
): CommandTreatment {
  if (intent === 'history' && state === 'reviewing')
    return { ...commands.history, background: 'surfaceMuted' };
  return commands[intent];
}

export function namedCommand(
  intent: CommandIntent,
  mode: 'compact' | 'wide'
): boolean {
  return intent === 'destination' && mode === 'wide';
}

export type ActionPurpose =
  | 'primary'
  | 'alternative'
  | 'support'
  | 'request-removal'
  | 'prerequisite';
export type ActionScope =
  | 'task'
  | 'item'
  | 'workflow'
  | 'choice'
  | 'command'
  | 'step'
  | 'lobby'
  | 'turn';

type Treatment = {
  readonly intent: ButtonIntent;
  readonly variant: ButtonVariant;
};
const purposeTreatment = {
  primary: { intent: 'primary', variant: 'solid' },
  alternative: { intent: 'neutral', variant: 'outline' },
  support: { intent: 'primary', variant: 'ghost' },
  'request-removal': { intent: 'danger', variant: 'outline' },
  prerequisite: { intent: 'neutral', variant: 'ghost' },
} as const satisfies Record<ActionPurpose, Treatment>;

type Capacity = {
  readonly size: ButtonSize;
  readonly fullWidth?: boolean;
  readonly flex?: 1 | 'content';
};
const scopeCapacity = {
  task: { size: 'md' },
  item: { size: 'sm' },
  choice: { size: 'md', flex: 1 },
  command: { size: 'sm', flex: 'content' },
  turn: { size: 'md', flex: 'content' },
  step: { size: 'lg', fullWidth: true },
  lobby: { size: 'lg' },
} as const satisfies Record<Exclude<ActionScope, 'workflow'>, Capacity>;

export function actionCapacity(
  scope: ActionScope,
  layout: LayoutMode
): Capacity {
  if (scope !== 'workflow') return scopeCapacity[scope];
  return layout === 'compact' ? scopeCapacity.step : scopeCapacity.task;
}

export function actionTreatment(
  purpose: ActionPurpose,
  selected: boolean | undefined
): Treatment {
  if (
    purpose === 'request-removal' ||
    purpose === 'prerequisite' ||
    selected === undefined
  )
    return purposeTreatment[purpose];
  return selected ? purposeTreatment.primary : purposeTreatment.alternative;
}

const summary = {
  direction: 'horizontal',
  align: 'center',
  grow: true,
} as const;
const boardTool = { shape: 'round', padding: 'md' } as const;
const activations = {
  'dismiss-monitor': { self: 'start', paddingY: 'xs' },
  'inspect-performance': {
    tint: false,
    direction: 'horizontal',
    align: 'center',
    gap: 'md',
    paddingX: 'md',
    paddingY: 'xs',
    width: 'full',
  },
  'visit-person': { ...summary, gap: 'sm', shape: 'control' },
  'open-edition': { ...summary, gap: 'md', shape: 'card', padding: 'md' },
  'review-move': { shape: 'chip', readableWhenDisabled: true },
  'clear-suggestion': { align: 'center', justify: 'center', shape: 'round' },
  'read-notification': {
    direction: 'horizontal',
    align: 'start',
    grow: true,
    shape: 'control',
  },
  'inspect-statistic': { shape: 'card' },
  'browse-friends': {},
  'edit-avatar': { shape: 'round' },
  'finish-coordinates': boardTool,
  'choose-coordinates': boardTool,
  'resume-space': {
    ...summary,
    self: 'stretch',
    gap: 'sm',
    paddingY: 'md',
    paddingStart: 'lg',
  },
  'visit-space': { grow: true, width: 'full' },
  'insert-query': {
    direction: 'horizontal',
    align: 'center',
    gap: 'sm',
    shape: 'chip',
  },
  'insert-column': { shape: 'chip', self: 'start' },
} as const satisfies Record<string, PressableProps>;

export type ActivationIntent = keyof typeof activations;

export function activationPolicy(
  intent: ActivationIntent,
  selected?: boolean
): PressableProps {
  if (intent === 'review-move')
    return { ...activations[intent], tint: !selected, pressed: selected };
  return activations[intent];
}

import {
  ArchiveIcon,
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  Columns2Icon,
  CopyIcon,
  EllipsisIcon,
  FlagIcon,
  LockIcon,
  LogInIcon,
  LogOutIcon,
  Maximize2Icon,
  MenuIcon,
  Minimize2Icon,
  MoonIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PanelTopIcon,
  PlusIcon,
  PowerIcon,
  RotateCcwIcon,
  SettingsIcon,
  ShareIcon,
  SmartphoneIcon,
  SquarePenIcon,
  SunIcon,
  Trash2Icon,
  UserIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from '@pkgs/ui-root-client-ts/icons';
import type { OverflowMenuAction } from '@pkgs/ui-root-client-ts/overflow-menu-button';
import type { Availability } from './semantic-status';
import type { Tracking } from './structure-policy';

const triggers = {
  entry: { size: 'sm', width: 'sm', icon: EllipsisIcon },
  sequence: { size: 'sm', width: 'md', icon: EllipsisIcon },
  profile: { size: 'md', width: 'lg', icon: EllipsisIcon },
  account: { size: 'md', width: 'lg', icon: MenuIcon },
  notebook: { size: 'xs', width: 'lg', icon: MenuIcon },
  workspace: { size: 'xs', width: 'lg', icon: EllipsisIcon },
  panels: { size: 'xs', width: 'lg', icon: PlusIcon },
} as const;

const tasks = {
  archive: [ArchiveIcon, 'record'],
  'copy-link': [CopyIcon, 'record'],
  rename: [SquarePenIcon, 'record'],
  leave: [LogOutIcon, 'exit'],
  stop: [PowerIcon, 'exit'],
  up: [ChevronUpIcon, 'ordering'],
  down: [ChevronDownIcon, 'ordering'],
  remove: [Trash2Icon, 'exit'],
  share: [ShareIcon, 'relationship'],
  unfriend: [XIcon, 'relationship'],
  block: [LockIcon, 'exit'],
  account: [UserIcon, 'navigation'],
  'sign-in': [LogInIcon, 'navigation'],
  settings: [SettingsIcon, 'navigation'],
  connectivity: [EllipsisIcon, 'device'],
  dark: [MoonIcon, 'device'],
  light: [SunIcon, 'device'],
  mute: [Volume2Icon, 'device'],
  unmute: [VolumeXIcon, 'device'],
  'haptics-on': [SmartphoneIcon, 'device'],
  'haptics-off': [SmartphoneIcon, 'device'],
  toggle: [EllipsisIcon, 'results'],
  json: [CopyIcon, 'transfer'],
  csv: [CopyIcon, 'transfer'],
  'clear-results': [Trash2Icon, 'clear'],
  'clear-notebook': [Trash2Icon, 'clear'],
  export: [CopyIcon, 'transfer'],
  'split-left': [PanelLeftIcon, 'arrange'],
  'split-right': [PanelRightIcon, 'arrange'],
  'split-top': [PanelTopIcon, 'arrange'],
  'split-bottom': [PanelBottomIcon, 'arrange'],
  'move-left': [ArrowLeftIcon, 'arrange'],
  'move-right': [ArrowRightIcon, 'arrange'],
  'move-top': [ArrowUpIcon, 'arrange'],
  'move-bottom': [ArrowDownIcon, 'arrange'],
  maximize: [Maximize2Icon, 'window'],
  restore: [Minimize2Icon, 'window'],
  equalize: [Columns2Icon, 'window'],
  close: [XIcon, 'window'],
  reset: [RotateCcwIcon, 'settings'],
  open: [PlusIcon, 'panels'],
} as const;

type OptionTask = keyof typeof tasks;
export type OptionScope = keyof typeof triggers;

export type Option = {
  readonly label: string;
  readonly run: () => void;
  readonly disabled?: boolean;
  readonly dataSet?: Tracking | undefined;
} & (
  | {
      readonly task: 'connectivity';
      readonly status: Availability;
      readonly description: string;
    }
  | { readonly task: 'open'; readonly panel: string }
  | { readonly task: 'block'; readonly reportReason?: string }
  | { readonly task: Exclude<OptionTask, 'connectivity' | 'open' | 'block'> }
);

export function optionsPolicy(scope: OptionScope) {
  return triggers[scope];
}

const OPTION_TASK_CUES: Readonly<
  Partial<Record<OptionTask, OverflowMenuAction['cue']>>
> = {
  archive: 'archive',
  'copy-link': 'copy',
  json: 'copy',
  csv: 'copy',
  export: 'copy',
  connectivity: 'forward',
  close: 'cancel',
  up: 'step-up',
  down: 'step-down',
  reset: 'retry',
  unfriend: 'press-destructive',
};

function cue(task: OptionTask): OverflowMenuAction['cue'] {
  const direct = OPTION_TASK_CUES[task];
  if (direct !== undefined) return direct;
  const group = tasks[task][1];
  if (group === 'navigation') return 'forward';
  if (group === 'exit' || group === 'clear') return 'press-destructive';
  return undefined;
}

const OPTION_IDS: Partial<Record<OptionTask, string>> = {
  dark: 'theme',
  light: 'theme',
  mute: 'sound',
  unmute: 'sound',
  'haptics-on': 'haptics',
  'haptics-off': 'haptics',
  restore: 'maximize',
  unfriend: 'remove',
};

function identifier(option: Option): string {
  if (option.task === 'open') return option.panel;
  if (option.task === 'block' && option.reportReason)
    return `block-report-${option.reportReason}`;
  return OPTION_IDS[option.task] ?? option.task;
}

export function optionPolicy(
  option: Option,
  next: Option | undefined
): OverflowMenuAction {
  const [icon, group] = tasks[option.task];
  return {
    id: identifier(option),
    icon: option.task === 'block' && option.reportReason ? FlagIcon : icon,
    label: option.label,
    onClick: option.run,
    disabled: option.disabled,
    dataSet: option.dataSet,
    subtitle: option.task === 'connectivity' ? option.description : undefined,
    cue: cue(option.task),
    tone: group === 'exit' || group === 'clear' ? 'destructive' : 'default',
    endsGroup: next !== undefined && group !== tasks[next.task][1],
  };
}

export function profilePolicy(context: {
  wide: boolean;
  requestPending: boolean;
}) {
  return {
    context: context.wide ? 'identity' : 'navigation',
    share: context.wide || !context.requestPending,
  } as const;
}

export function outcomePlan(
  result: 'completed' | 'deferred' | 'failed',
  retry: boolean
) {
  return {
    tone:
      result === 'completed'
        ? 'success'
        : result === 'deferred'
          ? 'info'
          : 'error',
    recoverable: result === 'failed' && retry,
  } as const;
}

export type OperationOutcome =
  | 'copy'
  | 'friend-request-sent'
  | 'friend-request-accepted'
  | 'friend-request-declined'
  | 'space-joined';

type KeyBinding = {
  readonly hint: string;
  readonly keys: readonly string[];
  readonly announce: string;
  readonly repeat?: true;
};
const puzzleOperations = {
  'undo-move': {
    hint: 'Z',
    keys: ['z', 'u', 'mod+z'],
    announce: 'Z U Control+Z Meta+Z',
    repeat: true,
  },
  'redo-move': {
    hint: 'Y',
    keys: ['y', 'shift+z', 'mod+shift+z', 'mod+y'],
    announce: 'Y Shift+Z Control+Shift+Z Meta+Shift+Z Control+Y Meta+Y',
    repeat: true,
  },
  'request-hint': { hint: 'H', keys: ['h'], announce: 'H' },
  'next-puzzle': { hint: 'N', keys: ['n'], announce: 'N' },
  'restart-attempt': { hint: 'R', keys: ['r'], announce: 'R' },
  'play-again': { hint: 'R', keys: ['r'], announce: 'R' },
  'review-progress': { hint: 'P', keys: ['p'], announce: 'P' },
  'return-to-board': {
    hint: 'Esc',
    keys: ['escape', 'p'],
    announce: 'Escape P',
  },
} satisfies Record<string, KeyBinding>;
export type PuzzleOperation = keyof typeof puzzleOperations;
function puzzleOperation(task: string): task is PuzzleOperation {
  return Object.hasOwn(puzzleOperations, task);
}
export function operationKeys(
  task: string | undefined
): KeyBinding | undefined {
  return task !== undefined && puzzleOperation(task)
    ? puzzleOperations[task]
    : undefined;
}
