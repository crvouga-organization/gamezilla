import { createSteadyEffect } from '@platform/clock-client/steady';
import type { CompanionPrompt } from '@platform/ui-client/companion-voice';
import {
  type CompanionMood,
  SpeakingAvatar,
  type SpeakingAvatarProps,
  type SpeakingAvatarSpeaker,
} from '@platform/ui-client/speaking-avatar';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { JSX } from '@solidjs/web';
import { Match, Show, Switch } from 'solid-js';
import {
  CompanionLine,
  type CompanionLineMove,
  type CompanionLineProps,
} from './companion-line/index';
import { instructionPlan } from './companion-policy';
import './hint-marks.css';

export type { CompanionLineMove as AssessedMove };
export type Commentary = Pick<
  CompanionLineProps,
  'prompt' | 'message' | 'contextKey' | 'move' | 'mood' | 'thinking' | 'hushed'
>;

export type {
  CompanionMood,
  CompanionPrompt,
  SpeakingAvatarSpeaker as CompanionSpeaker,
};

type Observation = {
  readonly observation: string;
  readonly purpose: string;
  readonly puzzleId: string;
};
type Prompt = Pick<
  SpeakingAvatarProps,
  'prompt' | 'message' | 'speaker' | 'mood' | 'contextKey'
> & { subject: JSX.Element };
type Instruction =
  | (Prompt & { purpose: 'lesson' })
  | (Prompt & {
      purpose: 'puzzle';
      waiting: boolean | undefined;
      evidence?: Observation | undefined;
    });

function InstructionPrompt(props: { instruction: Instruction }): JSX.Element {
  const mode = useLayoutMode();
  const plan = () => instructionPlan(props.instruction.purpose, mode());
  const evidence = () =>
    props.instruction.purpose === 'puzzle'
      ? props.instruction.evidence
      : undefined;
  return (
    <SpeakingAvatar
      prompt={props.instruction.prompt}
      numberOfLines={plan().lines}
      fixedHeight={plan().reserve}
      mood={props.instruction.mood}
      contextKey={props.instruction.contextKey}
      speaker={props.instruction.speaker}
      message={props.instruction.message}
      header={props.instruction.subject}
      bubbleResolving={
        props.instruction.purpose === 'puzzle' && props.instruction.waiting
      }
      dataSet={
        props.instruction.purpose === 'lesson'
          ? { testid: 'practice-prompt' }
          : evidence()
            ? { testid: 'puzzle-assistant' }
            : undefined
      }
      data-observation={evidence()?.observation}
      data-purpose={evidence()?.purpose}
      data-puzzle={evidence()?.puzzleId}
    />
  );
}

type WithPrompt = { readonly prompt?: CompanionPrompt | undefined };
type Reminder = WithPrompt & { mood?: CompanionMood | undefined } & (
    | { purpose: 'goal'; message: string; boardProvidesGoal: boolean }
    | { purpose: 'question' | 'outcome'; message: string }
  );
type CommentaryRequest = WithPrompt &
  (
    | { purpose: 'move'; commentary: Commentary }
    | (Pick<Commentary, 'message' | 'contextKey' | 'mood'> & {
        purpose: 'assessment';
      })
    | (Pick<Commentary, 'message' | 'contextKey' | 'mood'> & {
        purpose: 'summary';
        settled: boolean;
      })
    | (Pick<
        Commentary,
        'message' | 'contextKey' | 'mood' | 'thinking' | 'move'
      > & { purpose: 'analysis' })
  );

type GuidanceProps =
  | Instruction
  | Reminder
  | CommentaryRequest
  | (WithPrompt & { purpose: 'completion'; message: string });

function ReminderPrompt(props: { reminder: Reminder }): JSX.Element {
  const mode = useLayoutMode();
  const goal = () => props.reminder.purpose === 'goal';
  const supplied = () =>
    props.reminder.purpose === 'goal' && props.reminder.boardProvidesGoal;
  return (
    <Show when={!supplied() || mode() === 'wide'}>
      <CompanionLine
        hushed={!props.reminder.prompt}
        prompt={props.reminder.prompt}
        mood={props.reminder.mood}
        message={props.reminder.message}
        about={goal() ? 'game' : undefined}
        numberOfLines={props.reminder.purpose === 'outcome' ? 1 : 2}
        fixedHeight={goal()}
        dataSet={goal() ? { 'companion-hint': '' } : undefined}
      />
    </Show>
  );
}

function Assessment(props: { assessment: CommentaryRequest }): JSX.Element {
  const line = (): Commentary =>
    props.assessment.purpose === 'move'
      ? props.assessment.commentary
      : props.assessment;
  const whole = () =>
    props.assessment.purpose === 'summary' ||
    props.assessment.purpose === 'assessment';
  return (
    <CompanionLine
      prompt={line().prompt ?? props.assessment.prompt}
      message={line().message}
      contextKey={line().contextKey}
      thinking={line().thinking}
      mood={line().mood}
      move={line().move}
      about={whole() ? 'game' : undefined}
      hushed={
        props.assessment.purpose === 'summary'
          ? !props.assessment.settled
          : line().hushed
      }
      dataSet={
        props.assessment.purpose === 'assessment'
          ? { testid: 'companion-review-headline' }
          : props.assessment.purpose === 'analysis'
            ? { testid: 'companion-review-line' }
            : undefined
      }
    />
  );
}

function isCommentary(request: GuidanceProps): request is CommentaryRequest {
  return (
    request.purpose === 'move' ||
    request.purpose === 'analysis' ||
    request.purpose === 'summary' ||
    request.purpose === 'assessment'
  );
}

/** Present the companion's guidance for the current decision using the available advice. */
export function Guidance(props: GuidanceProps): JSX.Element {
  return (
    <Switch>
      <Match when={props.purpose === 'completion' && props}>
        {(done) => (
          <SpeakingAvatar
            prompt={done().prompt}
            message={done().message}
            mood="pleased"
            hushed={!done().prompt}
          />
        )}
      </Match>
      <Match
        when={
          (props.purpose === 'goal' ||
            props.purpose === 'question' ||
            props.purpose === 'outcome') &&
          props
        }
      >
        {(reminder) => <ReminderPrompt reminder={reminder()} />}
      </Match>
      <Match
        when={
          (props.purpose === 'puzzle' || props.purpose === 'lesson') && props
        }
      >
        {(instruction) => <InstructionPrompt instruction={instruction()} />}
      </Match>
      <Match when={isCommentary(props) && props}>
        {(assessment) => <Assessment assessment={assessment()} />}
      </Match>
    </Switch>
  );
}

const HINTED = 'data-hinted-cell';

function markCells(cells: readonly string[]): () => void {
  const named = new Set(cells);
  const mark = () => {
    for (const cell of document.querySelectorAll(
      `[data-companion-cell], [${HINTED}]`
    ))
      cell.toggleAttribute(
        HINTED,
        named.has(cell.getAttribute('data-companion-cell') ?? '')
      );
  };
  mark();
  const watcher = new MutationObserver(mark);
  watcher.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-companion-cell'],
  });
  return () => {
    watcher.disconnect();
    named.clear();
    mark();
  };
}

export type HintMarksProps = {
  /** The squares a hint is about, as the board names them. */
  readonly cells: readonly string[];
};

/** Outlines a hint's squares on the board for as long as the hint stands. */
export function HintMarks(props: HintMarksProps): JSX.Element {
  createSteadyEffect(
    () => [...props.cells],
    (cells) => (cells.length > 0 ? markCells(cells) : undefined)
  );
  return null;
}
