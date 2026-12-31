import { createSteadyEffect } from '@platform/clock-client/steady';
import { Button } from '@platform/ui-client/button';
import type { IconComponent } from '@platform/ui-client/create-icon';
import { createFocusTarget, type FocusTarget } from '@platform/ui-client/focus';
import { Icon } from '@platform/ui-client/icon';
import { IconButton } from '@platform/ui-client/icon-button';
import {
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  ArrowRightIcon,
  ArrowUpDownIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
  ChevronUpIcon,
  ClockIcon,
  CompassIcon,
  CopyIcon,
  CreditCardIcon,
  CrownIcon,
  EllipsisIcon,
  EyeIcon,
  FeedbackIcon,
  FlagIcon,
  Gamepad2Icon,
  HandshakeIcon,
  HistoryIcon,
  KeyRoundIcon,
  LayoutGridIcon,
  LightbulbIcon,
  ListChecksIcon,
  ListIcon,
  LogOutIcon,
  MailIcon,
  Maximize2Icon,
  Minimize2Icon,
  PlayIcon,
  PlusIcon,
  PowerIcon,
  RedoIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  SendIcon,
  ShareIcon,
  ShuffleIcon,
  SlidersHorizontalIcon,
  SquarePenIcon,
  Trash2Icon,
  UndoIcon,
  UserPlusIcon,
  UsersIcon,
  XIcon,
} from '@platform/ui-client/icons';
import { getLayoutMode } from '@platform/ui-client/layout-props';
import { explanationOf } from '@platform/ui-client/mutation-outcome-unknown-error';
import { Pressable } from '@platform/ui-client/pressable';
import {
  type UiCueChoice,
  useOptionalBreakpoint,
} from '@platform/ui-client/theme-context';
import {
  type UseMutationButtonParams,
  type UseMutationButtonResult,
  useMutationButton,
} from '@platform/ui-client/use-mutation-button';
import { VisuallyHidden } from '@platform/ui-client/visually-hidden';
import type { JSX } from '@solidjs/web';
import { createSignal, untrack } from 'solid-js';
import {
  type ActionPurpose,
  type ActionScope,
  type ActivationIntent,
  actionCapacity,
  actionTreatment,
  activationPolicy,
  type CommandIntent,
  commandPlan,
} from './action-policy';
import { commandCue, resolveActionCue } from './interaction-policy';
import type { Tracking } from './structure-policy';

export type { WhilePersonDecides } from '@platform/ui-client/mutation-lifecycle';

export type OperationLabels = UseMutationButtonParams['labels'];

const binding = Symbol('operation');

export type Operation = Pick<
  UseMutationButtonResult,
  'phase' | 'error' | 'run' | 'reset'
> & {
  readonly failureMessage: () => string | undefined;
  readonly [binding]: UseMutationButtonResult['buttonProps'];
};

import type { OperationOutcome } from './action-policy';

export type { OperationOutcome } from './action-policy';

type OperationRequest = Omit<
  UseMutationButtonParams,
  'successCue' | 'errorCue'
> & { outcome?: OperationOutcome | undefined };
export function useOperation(params: OperationRequest): Operation {
  const lifecycle = useMutationButton({
    inlineError: params.inlineError,
    operation: (...steps) => params.operation(...steps),
    get labels() {
      return params.labels;
    },
    get disabled() {
      return params.disabled;
    },
    get onSuccess() {
      return params.onSuccess;
    },
    get onError() {
      return params.onError;
    },
    get onPhaseChange() {
      return params.onPhaseChange;
    },
    get successCue() {
      return params.outcome;
    },
  });
  return {
    phase: lifecycle.phase,
    error: lifecycle.error,
    failureMessage: () =>
      lifecycle.phase() === 'error'
        ? (explanationOf(lifecycle.error()) ?? params.labels.error)
        : undefined,
    run: lifecycle.run,
    reset: lifecycle.reset,
    [binding]: lifecycle.buttonProps,
  };
}

const destination = Symbol('continuation');
export type Continuation = {
  readonly [destination]: FocusTarget;
  readonly resume: () => void;
};

export function useContinuation(): Continuation {
  return createContinuation('idle');
}

function createContinuation(initial: 'idle' | 'pending'): Continuation {
  const entry = createFocusTarget();
  const [waiting, request] = createSignal(initial === 'pending');
  createSteadyEffect(
    () => waiting() && entry.mounted(),
    (ready) => {
      if (ready && entry.focus({ preventScroll: true })) request(false);
    }
  );
  return { [destination]: entry.target, resume: () => request(true) };
}

function actionContinuation(props: ActionProps) {
  if (untrack(() => props.task === 'continue-lesson')) {
    const step = createContinuation('pending');
    return { focusTarget: step[destination] };
  }
  if (!('continuation' in props)) return {};
  return {
    get focusTarget() {
      return props.continuation?.[destination];
    },
  };
}

type Trigger =
  | { run: () => void; submit?: never; disabled?: boolean | undefined }
  | { submit: true; run?: never; disabled?: boolean | undefined }
  | { disabled: true; run?: never; submit?: never };

type ActionSource =
  | (Trigger & {
      label: JSX.Element;
      operation?: never;
      pending?: boolean;
      pendingLabel?: JSX.Element;
    })
  | {
      operation: Operation;
      disabled?: boolean | undefined;
      /** The same work is under way without this button having started it. */
      pending?: boolean;
      label?: never;
      run?: never;
      submit?: never;
      pendingLabel?: never;
    };

export type ActionProps = ActionSource & {
  /**
   * What the action is to its view. Required, because `primary` is a claim:
   * a view has one main action, and everything beside it is something else.
   */
  purpose: ActionPurpose;
  scope?: ActionScope | undefined;
  task?: ActionTask | undefined;
  cue?: UiCueChoice | undefined;
  name?: string | undefined;
  describedBy?: string | undefined;
  selected?: boolean | undefined;
  expanded?: boolean | undefined;
  controls?: string | undefined;
  opens?: 'menu' | 'dialog' | undefined;
  continuation?: Continuation | undefined;
  dataSet?: Tracking | undefined;
};

/** A single action with an explicit owner for activation and any pending state. */
export function Action(props: ActionProps): JSX.Element {
  const breakpoint = useOptionalBreakpoint();
  const target = actionContinuation(props);
  const keys = () => operationKeys(props.task);
  const source = () => props.operation?.[binding];
  const capacity = () =>
    actionCapacity(
      props.scope ?? 'task',
      props.scope === 'workflow' && breakpoint
        ? getLayoutMode(breakpoint())
        : 'wide'
    );
  const treatment = () => actionTreatment(props.purpose, props.selected);
  return (
    <Button
      title={source()?.title ?? props.label}
      onClick={source()?.onClick ?? props.run}
      type={props.submit ? 'submit' : 'button'}
      cue={resolveActionCue(props.cue, source()?.cue, props.task)}
      locked={props.purpose === 'prerequisite'}
      intent={treatment().intent}
      variant={treatment().variant}
      size={capacity().size}
      fullWidth={capacity().fullWidth}
      flex={capacity().flex}
      icon={props.task === undefined ? undefined : taskSymbols[props.task]}
      disabled={props.disabled === true || source()?.disabled === true}
      loading={source()?.loading === true || props.pending}
      loadingLabel={source()?.loadingLabel ?? props.pendingLabel}
      aria-label={props.name}
      aria-describedby={props.describedBy}
      aria-pressed={props.selected}
      aria-expanded={props.expanded}
      aria-controls={props.controls}
      aria-haspopup={props.opens}
      aria-keyshortcuts={keys()?.announce}
      keyHint={keys()?.hint}
      shortcuts={keys()?.keys}
      shortcutRepeat={keys()?.repeat}
      {...target}
      dataSet={props.dataSet}
      companionTarget={props.task}
    />
  );
}

const operations = {
  'randomize-seed': ShuffleIcon,
  'copy-seed': CopyIcon,
  'undo-wall': UndoIcon,
  'undo-round': UndoIcon,
  'take-control': ArrowLeftRightIcon,
  'edit-move': XIcon,
  'shuffle-rack': ShuffleIcon,
  'recall-tiles': UndoIcon,
  'more-moves': EllipsisIcon,
  'remove-attachment': XIcon,
  'save-snapshot': SaveIcon,
  'reload-snapshot': RotateCcwIcon,
  'purge-snapshots': Trash2Icon,
  'find-command': SearchIcon,
  'remove-instance': XIcon,
  'insert-below': PlusIcon,
  'move-earlier': ChevronUpIcon,
  'move-later': ChevronDownIcon,
  'duplicate-cell': CopyIcon,
  'delete-cell': Trash2Icon,
  'run-cell': PlayIcon,
  'run-notebook': PlayIcon,
  'append-cell': PlusIcon,
} satisfies Partial<Record<CommandIntent, IconComponent>>;

type Command = {
  label: string;
  run: () => void;
  disabled?: boolean | undefined;
  dataSet?: Tracking | undefined;
} & (
  | { intent: Exclude<keyof typeof operations, 'more-moves'> }
  | { intent: 'more-moves'; expanded: boolean; continuation: Continuation }
  | {
      intent: 'history';
      movement: 'start' | 'back' | 'forward' | 'end';
      reviewing: boolean;
    }
  | { intent: 'maximize-window'; maximized: boolean }
);

function symbol(command: Command): IconComponent {
  if (command.intent === 'history') return taskSymbols[command.movement];
  if (command.intent === 'maximize-window')
    return command.maximized ? Minimize2Icon : Maximize2Icon;
  return operations[command.intent];
}

/** A command in a related set. The owner supplies the operation, accessible name and domain state. */
export function Command(props: Command): JSX.Element {
  const plan = () =>
    commandPlan(
      props.intent,
      props.intent === 'history' && props.reviewing ? 'reviewing' : 'current'
    );
  return (
    <IconButton
      label={props.label}
      cue={commandCue(props)}
      onClick={props.run}
      disabled={props.disabled}
      size={plan().size}
      background={plan().background}
      tooltip={plan().tooltip}
      aria-expanded={props.intent === 'more-moves' ? props.expanded : undefined}
      aria-pressed={
        props.intent === 'maximize-window' ? props.maximized : undefined
      }
      focusTarget={
        props.intent === 'more-moves'
          ? props.continuation?.[destination]
          : undefined
      }
      dataSet={props.dataSet}
    >
      <Icon icon={symbol(props)} size={plan().glyph} />
    </IconButton>
  );
}

type Control = 'clear-suggestion' | 'finish-coordinates' | 'choose-coordinates';
type Activation = {
  run: () => void;
  disabled?: boolean;
  testId?: string | undefined;
  dataSet?: Tracking | undefined;
} & (
  | {
      intent: Control;
      name: string;
      children?: never;
      continuation?: Continuation;
    }
  | ({ selected: boolean; children: JSX.Element } & (
      | { intent: 'review-move'; name: string }
      | { intent: 'inspect-statistic'; name?: never }
    ))
  | {
      intent: 'inspect-performance';
      name: string;
      expanded: boolean;
      children: JSX.Element;
    }
  | {
      intent: Exclude<
        ActivationIntent,
        Control | 'review-move' | 'inspect-statistic' | 'inspect-performance'
      >;
      name?: string;
      children: JSX.Element;
    }
);

function activationLabel(props: Activation): JSX.Element {
  switch (props.intent) {
    case 'clear-suggestion':
      return <XIcon size="xs" tone="secondary" />;
    case 'finish-coordinates':
      return <CheckIcon size="md" />;
    case 'choose-coordinates':
      return <LayoutGridIcon size="md" />;
    default:
      return props.children;
  }
}

/** Activate a record or game target. Toggle and disclosure state are required for their respective behaviors. */
export function Activate(props: Activation): JSX.Element {
  const describeContent = () =>
    props.intent === 'inspect-performance' ||
    props.intent === 'visit-space' ||
    props.intent === 'browse-friends' ||
    props.intent === 'resume-space';
  const selected = () => ('selected' in props ? props.selected : undefined);
  return (
    <Pressable
      {...activationPolicy(props.intent, selected())}
      onPress={props.run}
      disabled={props.disabled}
      aria-label={describeContent() ? undefined : props.name}
      aria-expanded={
        props.intent === 'inspect-performance' ? props.expanded : undefined
      }
      focusTarget={
        props.intent === 'choose-coordinates'
          ? props.continuation?.[destination]
          : undefined
      }
      testId={props.testId}
      dataSet={props.dataSet}
    >
      {describeContent() ? <VisuallyHidden>{props.name}</VisuallyHidden> : null}
      {activationLabel(props)}
    </Pressable>
  );
}

import { operationKeys, type PuzzleOperation } from './action-policy';

const puzzleSymbols = {
  'undo-move': UndoIcon,
  'redo-move': RedoIcon,
  'request-hint': LightbulbIcon,
  'next-puzzle': ArrowRightIcon,
  'restart-attempt': RotateCcwIcon,
  'play-again': PlayIcon,
  'review-progress': ListChecksIcon,
  'return-to-board': undefined,
} satisfies Record<PuzzleOperation, IconComponent | undefined>;
const taskSymbols = {
  ...puzzleSymbols,
  'continue-lesson': ArrowRightIcon,
  advance: ArrowRightIcon,
  play: PlayIcon,
  refresh: RefreshCwIcon,
  restart: RotateCcwIcon,
  skip: ChevronsRightIcon,
  return: ArrowLeftIcon,
  resign: FlagIcon,
  copy: CopyIcon,
  list: ListIcon,
  history: HistoryIcon,
  report: FeedbackIcon,
  unlock: KeyRoundIcon,
  share: ShareIcon,
  more: EllipsisIcon,
  accept: CheckIcon,
  hint: LightbulbIcon,
  undo: UndoIcon,
  redo: RedoIcon,
  coordinates: LayoutGridIcon,
  reveal: EyeIcon,
  cancel: XIcon,
  create: PlusIcon,
  send: SendIcon,
  email: MailIcon,
  passkey: KeyRoundIcon,
  billing: CreditCardIcon,
  invite: UserPlusIcon,
  'new-game': Gamepad2Icon,
  first: ChevronsLeftIcon,
  previous: ChevronLeftIcon,
  next: ChevronRightIcon,
  review: ListChecksIcon,
  exchange: ArrowLeftRightIcon,
  draw: HandshakeIcon,
  clock: ClockIcon,
  preferences: SlidersHorizontalIcon,
  move: CompassIcon,
  stop: PowerIcon,
  leave: LogOutIcon,
  edit: SquarePenIcon,
  shuffle: ShuffleIcon,
  opponent: UsersIcon,
  claim: CrownIcon,
  'place-horizontal': ArrowLeftRightIcon,
  'place-vertical': ArrowUpDownIcon,
  'flip-board': RefreshCwIcon,
  retry: RotateCcwIcon,
  reload: RefreshCwIcon,
  clear: XIcon,
  latest: ChevronsRightIcon,
  jump: ChevronsRightIcon,
  start: ChevronsLeftIcon,
  back: ChevronLeftIcon,
  forward: ChevronRightIcon,
  end: ChevronsRightIcon,
} as const;

export type ActionTask = keyof typeof taskSymbols;

import { useToast } from '@platform/ui-client/toaster';
import { outcomePlan } from './action-policy';

type Outcome =
  | {
      result: 'completed' | 'deferred';
      message: JSX.Element;
      testId?: string;
      retry?: never;
    }
  | {
      result: 'failed';
      message: JSX.Element;
      retry?: (() => void) | undefined;
      testId?: never;
    };

export function useOutcome() {
  const events = useToast();
  return (outcome: Outcome) => {
    const plan = outcomePlan(outcome.result, outcome.retry !== undefined);
    return events[plan.tone](outcome.message, {
      dataSet:
        outcome.testId === undefined ? undefined : { testid: outcome.testId },
      retry:
        plan.recoverable && outcome.retry
          ? { onClick: outcome.retry }
          : undefined,
    });
  };
}

export {
  useConfirmNavigation,
  usePendingOperation,
} from '@platform/ui-client/pending-navigation';
export { useAfterOpeningReveal } from '@platform/ui-client/render-application';
export { changeDestination } from '@platform/ui-client/use-breadcrumb-nav';
