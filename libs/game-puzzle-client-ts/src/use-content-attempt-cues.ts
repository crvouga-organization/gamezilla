import type { CoachPrompt } from '@pkgs/game-coach-client-ts/guidance';
import {
  type PracticeEvent,
  practicePrompt,
  practiceVoice,
} from '@pkgs/game-coach-shared-ts/practice-voice';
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
  /** Labelled for beginners: the coach leaves the player to it. */
  readonly easy?: boolean | undefined;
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

/** A step the player made; one the hint played answers the hint. */
function stepEvent(played: Played | null): PracticeEvent {
  return played?.hint ? { kind: 'hint', solution: false } : { kind: 'step' };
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
  const show = (now: AttemptShown, said: PracticeEvent) =>
    setPrompt({
      scope: 'pack',
      key: `${now.attemptId}:${++event}`,
      ...practicePrompt(
        practiceVoice(said, {
          game: now.game,
          easy: now.easy === true,
          misses: 0,
          hinted: hintedAttempt === now.attemptId,
        })
      ),
    });
  const finish = (now: AttemptShown, played: Played | null) => {
    port.play(now.packComplete ? 'pack-completed' : 'puzzle-solved');
    if (!played) {
      setPrompt(undefined);
      return;
    }
    show(now, { kind: 'solved', packComplete: !!now.packComplete });
  };
  const move = (now: ReadyAttempt, before: ReadyAttempt) => {
    if (before.state === now.state && before.complete === now.complete) return;
    const played = args.played.take();
    if (played?.hint) hintedAttempt = now.attemptId;
    const emitted = moveCues(args.cues, played, before.state, now);
    for (const cue of emitted) port.play(cue);
    if (!before.complete && now.complete) finish(now, played);
    else if (!now.complete) show(now, stepEvent(played));
  };
  createEffect(args.shown, (now, before) => {
    if (!ready(now)) {
      setPrompt(undefined);
      return;
    }
    if (!ready(before) || before.attemptId !== now.attemptId) {
      args.played.take();
      if (now.complete) setPrompt(undefined);
      else show(now, { kind: 'started' });
      return;
    }
    move(now, before);
  });
  return prompt;
}
