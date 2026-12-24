import {
  StoryPackActions,
  StoryPackAttempt,
  type StoryPackPuzzle,
} from '@product/game-puzzle-client/content-attempt-story.example';
import { sokobanPuzzleContent } from '@product/sokoban-shared/sokoban-puzzle-content';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, Show, untrack } from 'solid-js';
import { sokobanPuzzleFrame } from './sokoban-game-client';
import { SokobanPlayerView, SokobanReview } from './sokoban-player';

function StoryWayOn(props: {
  opened: string;
  nextTitle: string;
  complete: boolean;
  onOpen: (destination: string) => void;
}): JSX.Element {
  return (
    <>
      <Supplement purpose="description" testId="story-way-on-opened">
        {props.opened}
      </Supplement>
      <StoryPackActions
        next={
          props.complete
            ? {
                title: props.nextTitle,
                open: () => props.onOpen(props.nextTitle),
              }
            : undefined
        }
        onOverview={() => props.onOpen('Pack overview')}
      />
    </>
  );
}

function StoryControls(props: {
  disabled: boolean;
  readable: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRestart: () => void;
}) {
  return (
    <Section purpose="commands">
      <Show when={props.readable}>
        <Action
          scope="item"
          purpose="alternative"
          task="undo-move"
          label="Undo"
          disabled={props.disabled || !props.canUndo}
          run={props.onUndo}
        />
        <Action
          scope="item"
          purpose="alternative"
          task="redo-move"
          label="Redo"
          disabled={props.disabled || !props.canRedo}
          run={props.onRedo}
        />
        <Action
          scope="item"
          purpose="alternative"
          task="restart-attempt"
          label="Restart"
          disabled={props.disabled}
          run={props.onRestart}
        />
      </Show>
    </Section>
  );
}

const TWO_CRATES_PUZZLE = {
  title: 'Two crates',
  difficulty: 'Easy',
  description: 'Push each crate onto a goal.',
  pack: { title: 'Warehouse basics', position: 3, total: 4 },
} satisfies StoryPackPuzzle;

type HistorySource = { readonly definition: string; readonly state: string };

function startingHistory(source: HistorySource): string[] {
  const start = sokobanPuzzleContent.rules.initial(source.definition);
  return start.accepted && start.state !== source.state
    ? [start.state, source.state]
    : [source.state];
}

function restartState(definition: string): string {
  const initial = sokobanPuzzleContent.rules.initial(definition);
  if (!initial.accepted) throw new Error('Invalid restart');
  return initial.state;
}

function createHistoryStack(source: HistorySource) {
  const [history, setHistory] = createSignal(
    untrack(() => startingHistory(source))
  );
  const [cursor, setCursor] = createSignal(untrack(() => history().length - 1));
  return {
    state: () => history()[cursor()] ?? source.state,
    canUndo: () => cursor() > 0,
    canRedo: () => cursor() < history().length - 1,
    undo: () => setCursor((value) => value - 1),
    redo: () => setCursor((value) => value + 1),
    record: (next: string) => {
      setHistory((values) => [...values.slice(0, cursor() + 1), next]);
      setCursor((value) => value + 1);
    },
    restart: () => {
      setHistory([restartState(source.definition)]);
      setCursor(0);
    },
  };
}

type HistoryStack = ReturnType<typeof createHistoryStack>;

function HistoryControls(props: {
  readonly definition: string;
  readonly disabled: boolean;
  readonly stack: HistoryStack;
}): JSX.Element {
  return (
    <StoryControls
      disabled={props.disabled}
      readable={
        sokobanPuzzleContent.rules.validateDefinition(props.definition).valid
      }
      canUndo={props.stack.canUndo()}
      canRedo={props.stack.canRedo()}
      onUndo={props.stack.undo}
      onRedo={props.stack.redo}
      onRestart={props.stack.restart}
    />
  );
}

function HistoryWayOn(props: {
  readonly opened: string;
  readonly nextTitle: string | undefined;
  readonly complete: boolean;
  readonly onOpen: (destination: string) => void;
}): JSX.Element {
  return (
    <StoryWayOn
      opened={props.opened}
      nextTitle={props.nextTitle ?? 'Lift'}
      complete={props.complete}
      onOpen={props.onOpen}
    />
  );
}

function HistoryPlayer(props: {
  readonly definition: string;
  readonly disabled: boolean;
  readonly opened: string;
  readonly stack: HistoryStack;
  readonly onAction: (action: string) => void;
  readonly onOpenLibrary: () => void;
}): JSX.Element {
  return (
    <>
      <Supplement purpose="description" testId="story-way-on-opened">
        {props.opened}
      </Supplement>
      <SokobanPlayerView
        onReturnToLibrary={props.onOpenLibrary}
        context={{ kind: 'pack', shellOffersWayOn: true }}
        definition={props.definition}
        state={props.stack.state()}
        disabled={props.disabled}
        onAction={props.onAction}
        onUndo={props.stack.canUndo() ? props.stack.undo : undefined}
      />
    </>
  );
}

type HistoryProps = {
  actions?: readonly string[] | undefined;
  definition: string;
  state: string;
  disabled: boolean;
  onAction: (action: string) => void;
  onOpenLibrary: () => void;
  puzzle?: StoryPackPuzzle;
  nextTitle?: string;
};

function createHistoryRun(props: HistoryProps) {
  const rules = sokobanPuzzleContent.rules;
  const stack = createHistoryStack(props);
  const complete = createMemo(() =>
    rules.complete(props.definition, stack.state())
  );
  const [completionSaved, setCompletionSaved] = createSignal(
    untrack(() => complete())
  );
  const [opened, setOpened] = createSignal('');
  const open = (destination: string) => {
    setOpened(destination);
    props.onOpenLibrary();
  };
  const onAction = (action: string) => {
    const next = rules.apply(props.definition, stack.state(), action);
    if (!next.accepted) throw new Error('Player sent a refused move');
    props.onAction(action);
    if (rules.complete(props.definition, next.state)) setCompletionSaved(true);
    stack.record(next.state);
  };
  return { stack, complete, completionSaved, opened, open, onAction };
}

function figures(definition: string, state: string) {
  const values = sokobanPuzzleContent.statistics?.(definition, state) ?? {};
  return Object.entries(sokobanPuzzleFrame.stats).map(([key, label]) => ({
    key,
    label: label(),
    value: String(values[key] ?? 0),
  }));
}

export function SokobanHistory(props: HistoryProps) {
  const run = createHistoryRun(props);
  const moveTarget = createMemo(
    () =>
      sokobanPuzzleContent.moveTarget?.(props.definition, run.stack.state()) ??
      null
  );
  return (
    <StoryPackAttempt
      puzzle={props.puzzle ?? TWO_CRATES_PUZZLE}
      complete={run.complete()}
      solvedBefore={run.completionSaved()}
      figures={figures(props.definition, run.stack.state())}
      moveTarget={moveTarget()}
      wayOn={
        <HistoryWayOn
          opened={run.opened()}
          nextTitle={props.nextTitle}
          complete={run.complete()}
          onOpen={run.open}
        />
      }
      disabled={props.disabled}
      player={
        <HistoryPlayer
          definition={props.definition}
          disabled={props.disabled}
          opened={run.opened()}
          stack={run.stack}
          onAction={run.onAction}
          onOpenLibrary={props.onOpenLibrary}
        />
      }
      support={
        <SokobanReview
          definition={props.definition}
          state={run.stack.state()}
          actions={props.actions}
          onAction={run.onAction}
          disabled={props.disabled}
        />
      }
      controls={
        <HistoryControls
          definition={props.definition}
          disabled={props.disabled}
          stack={run.stack}
        />
      }
      replay={
        <Action
          purpose="alternative"
          task="restart-attempt"
          label="Play again"
          run={run.stack.restart}
        />
      }
    />
  );
}
