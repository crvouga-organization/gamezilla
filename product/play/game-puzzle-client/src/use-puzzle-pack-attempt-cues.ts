import { createSteadyEffect } from '@platform/clock-client/steady';
import type { GameCues, TableCue } from '@platform/turn-game-shared/game-cue';
import type { CompanionPrompt } from '@product/game-companion-client/guidance';
import {
  type PracticeEvent,
  practicePrompt,
  practiceVoice,
} from '@product/game-companion-shared/practice-voice';
import type { PuzzlePacksFrame } from '@product/puzzle-draft-client/puzzle-packs-client';
import { useGameCuePort } from '@product/turn-game-client/game-cue-port';
import { type Accessor, createSignal, untrack } from 'solid-js';

export type AttemptPrompt = CompanionPrompt & {
  readonly hintMessage?: string | undefined;
};

type AttemptShown = {
  readonly game: string;
  readonly attemptId: string;
  readonly definition: string;
  readonly read: boolean;
  readonly state: string | undefined;
  readonly complete: boolean;
  readonly packComplete?: boolean | undefined;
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

function promptFor(now: AttemptShown, said: PracticeEvent, hinted: boolean) {
  return practicePrompt(
    practiceVoice(said, {
      game: now.game,
      easy: now.easy === true,
      misses: 0,
      hinted,
    })
  );
}

function hintMessage(
  explain: PuzzlePacksFrame['explainHint'],
  played: Played | null,
  before: ReadyAttempt,
  now: ReadyAttempt
): string | undefined {
  if (!explain || !played?.hint) return undefined;
  return (
    explain({
      definition: now.definition,
      before: before.state,
      action: played.action,
      after: now.state,
    }) ?? undefined
  );
}

export function useContentAttemptCues(args: {
  readonly shown: Accessor<AttemptShown>;
  readonly played: PlayedAction;
  readonly cues: GameCues | undefined;
  readonly explainHint?: PuzzlePacksFrame['explainHint'];
}): Accessor<AttemptPrompt | undefined> {
  const [prompt, setPrompt] = createSignal<AttemptPrompt>();
  const port = useGameCuePort();
  let event = 0;
  let hintedAttempt: string | undefined;
  const show = (now: AttemptShown, said: PracticeEvent, message?: string) =>
    setPrompt({
      scope: 'pack',
      key: `${now.attemptId}:${++event}`,
      ...promptFor(now, said, hintedAttempt === now.attemptId),
      hintMessage: message,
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
    else if (!now.complete)
      show(
        now,
        stepEvent(played),
        hintMessage(args.explainHint, played, before, now)
      );
  };
  createSteadyEffect(args.shown, (now, before) => {
    if (!ready(now)) {
      setPrompt(undefined);
      return;
    }
    if (
      !ready(before) ||
      before.attemptId !== now.attemptId ||
      before.definition !== now.definition
    ) {
      args.played.take();
      if (now.complete) setPrompt(undefined);
      else show(now, { kind: 'started' });
      return;
    }
    move(now, before);
  });
  return prompt;
}
