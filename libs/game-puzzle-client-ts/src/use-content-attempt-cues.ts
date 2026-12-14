import type { CoachPrompt } from '@pkgs/game-coach-client-ts/guidance';
import { useGameCuePort } from '@pkgs/turn-game-client-ts/game-cue-port';
import type { GameCues, TableCue } from '@pkgs/turn-game-shared-ts/game-cue';
import { type Accessor, createEffect, createSignal, untrack } from 'solid-js';

type AttemptShown = {
  readonly game: string;
  readonly attemptId: string;
  readonly definition: string;
  readonly read: boolean;
  readonly state: string | undefined;
  readonly complete: boolean;
  readonly packComplete?: boolean | undefined;
};

type Played = { readonly action: string; readonly hint: boolean };
export type PlayedAction = {
  readonly note: (action: string, hint?: boolean) => void;
  readonly take: () => Played | null;
};

export function createPlayedAction(): PlayedAction {
  let held: Played | null = null;
  return {
    note: (action, hint = false) => {
      held = { action, hint };
    },
    take: () => {
      const action = held;
      held = null;
      return action;
    },
  };
}

const MILESTONES: readonly TableCue[] = [
  'path-cut',
  'pair-connected',
  'crate-home',
  'word-accepted',
  'push',
];

function progressQuery(
  cues: readonly TableCue[],
  played: Played | null
): CoachPrompt['query'] {
  if (played?.hint) return { concept: 'puzzleHint' };
  const topic = MILESTONES.find((cue) => cues.includes(cue));
  return topic
    ? { concept: 'puzzleProgress', topic }
    : { concept: 'observing' };
}

type ReadyAttempt = AttemptShown & { state: string };

function ready(now: AttemptShown | undefined): now is ReadyAttempt {
  return !!now?.read && now.state !== undefined;
}

function moveCues(
  cues: GameCues | undefined,
  played: Played | null,
  before: string,
  now: ReadyAttempt
): readonly TableCue[] {
  if (!played || typeof cues !== 'function') return [];
  return untrack(() =>
    cues({
      before,
      after: now.state,
      action: played.action,
      mover: 'viewer',
      definition: now.definition,
    })
  );
}

export function useContentAttemptCues(args: {
  readonly shown: Accessor<AttemptShown>;
  readonly played: PlayedAction;
  readonly cues: GameCues | undefined;
}): Accessor<CoachPrompt | undefined> {
  const [prompt, setPrompt] = createSignal<CoachPrompt>();
  const port = useGameCuePort();
  let event = 0;
  let hintedAttempt: string | undefined;
  const show = (now: AttemptShown, query: CoachPrompt['query']) =>
    setPrompt({
      scope: 'pack',
      key: `${now.attemptId}:${++event}`,
      query,
      idle: now.complete
        ? undefined
        : { concept: 'puzzleIdle', game: now.game },
    });
  const finish = (now: AttemptShown, played: Played | null) => {
    port.play(now.packComplete ? 'pack-completed' : 'puzzle-solved');
    if (!played) {
      setPrompt(undefined);
      return;
    }
    show(now, {
      concept: 'puzzleSolved',
      packComplete: !!now.packComplete,
      usedHint: hintedAttempt === now.attemptId,
    });
  };
  const move = (now: ReadyAttempt, before: ReadyAttempt) => {
    if (before.state === now.state && before.complete === now.complete) return;
    const played = args.played.take();
    if (played?.hint) hintedAttempt = now.attemptId;
    const emitted = moveCues(args.cues, played, before.state, now);
    for (const cue of emitted) port.play(cue);
    if (!before.complete && now.complete) finish(now, played);
    else if (!now.complete) show(now, progressQuery(emitted, played));
  };
  createEffect(args.shown, (now, before) => {
    if (!ready(now)) {
      setPrompt(undefined);
      return;
    }
    if (!ready(before) || before.attemptId !== now.attemptId) {
      args.played.take();
      if (now.complete) setPrompt(undefined);
      else show(now, { concept: 'puzzleStarted', game: now.game });
      return;
    }
    move(now, before);
  });
  return prompt;
}
