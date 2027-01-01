import { expect, test } from 'bun:test';
import type { GameCue, GameCues } from '@platform/turn-game-shared/game-cue';
import {
  createPlayedAction,
  useContentAttemptCues,
} from '@product/game-puzzle-client/use-puzzle-pack-attempt-cues';
import { GameCuePortProvider } from '@product/turn-game-client/game-cue-port';
import { render } from '@solidjs/testing-library';
import type { JSX } from '@solidjs/web';
import { createSignal, flush } from 'solid-js';

type Shown = Parameters<typeof useContentAttemptCues>[0]['shown'];

const opened = {
  game: 'paths',
  attemptId: 'a1',
  definition: 'd1',
  read: true,
  state: 's0',
  complete: false,
} as const;

function attempt(
  cues: GameCues | undefined,
  explainHint?: Parameters<typeof useContentAttemptCues>[0]['explainHint']
) {
  const heard: GameCue[] = [];
  const played = createPlayedAction();
  const [shown, setShown] = createSignal<ReturnType<Shown>>(opened);
  let prompt: ReturnType<typeof useContentAttemptCues> = () => undefined;
  function Probe(): JSX.Element {
    prompt = useContentAttemptCues({ shown, played, cues, explainHint });
    return null;
  }
  render(() => (
    <GameCuePortProvider port={{ play: (cue) => heard.push(cue) }}>
      <Probe />
    </GameCuePortProvider>
  ));
  return {
    heard,
    played,
    prompt: () => prompt(),
    show: (next: Partial<ReturnType<Shown>>) => {
      setShown({ ...shown(), ...next });
      flush();
    },
  };
}

test('an action the person played sounds the cues the game declares for it', () => {
  const probe = attempt(({ action, mover }) =>
    action === 'push' && mover === 'viewer' ? ['push'] : ['move']
  );
  probe.played.note('push');
  probe.show({ state: 's1' });
  expect(probe.heard).toEqual(['push']);
});

test('the cues of a played action are given the definition of the puzzle', () => {
  const probe = attempt(({ definition }) =>
    definition === 'd1' ? ['crate-home'] : []
  );
  probe.played.note('push');
  probe.show({ state: 's1' });
  expect(probe.heard).toEqual(['crate-home']);
});

test('a position change nobody played, such as a restart, sounds nothing', () => {
  const probe = attempt(() => ['move']);
  probe.show({ state: 's1' });
  probe.show({ state: 's0' });
  expect(probe.heard).toEqual([]);
});

test('finishing an attempt sounds it solved once, after the move that finished it', () => {
  const probe = attempt(() => ['crate-home']);
  probe.played.note('push');
  probe.show({ state: 's1', complete: true });
  probe.show({ state: 's1', complete: true });
  expect(probe.heard).toEqual(['crate-home', 'puzzle-solved']);
});

test('opening an attempt, or one already solved, is silent', () => {
  const probe = attempt(() => ['move']);
  expect(probe.prompt()?.query).toEqual({
    concept: 'puzzleStarted',
    game: 'paths',
  });
  probe.show({ read: false, state: undefined });
  expect(probe.prompt()).toBeUndefined();
  probe.show({ read: true, state: 's9', complete: true });
  expect(probe.prompt()).toBeUndefined();
  expect(probe.heard).toEqual([]);
});

test('a game whose cues are not declared as a function is heard only when it is solved', () => {
  const probe = attempt('board-owned');
  probe.show({ state: 's1' });
  probe.show({ state: 's2', complete: true });
  expect(probe.heard).toEqual(['puzzle-solved']);
});

test('finishing the last puzzle of a pack plays pack-completed instead of puzzle-solved', () => {
  const probe = attempt(() => ['pair-connected']);
  probe.played.note('connect');
  probe.show({ state: 's1', complete: true, packComplete: true });
  expect(probe.heard).toEqual(['pair-connected', 'pack-completed']);
  expect(probe.prompt()?.query).toEqual({
    concept: 'puzzleSolved',
    game: 'paths',
    packComplete: true,
    retried: false,
    usedHint: false,
    multipleMoves: false,
  });
  expect(probe.prompt()?.idle).toBeUndefined();
});

test('moves are left to the player: no running commentary and no idle reminders', () => {
  const probe = attempt(({ action }) =>
    action === 'cut' ? ['pair-connected', 'path-cut'] : ['path-extend']
  );
  probe.played.note('cut');
  probe.show({ state: 's1' });
  const quiet = probe.prompt();
  expect(quiet?.query).toEqual({ concept: 'observing' });
  expect(quiet?.idle).toBeUndefined();
  probe.show({ state: 's1' });
  expect(probe.prompt()).toBe(quiet);
  probe.played.note('draw');
  probe.show({ state: 's2' });
  expect(probe.prompt()?.query).toEqual({ concept: 'observing' });
  expect(probe.prompt()?.key).not.toBe(quiet?.key);
});

test('an easy puzzle is solved in peace; a harder one is acknowledged', () => {
  const easy = attempt(() => []);
  easy.show({ easy: true, attemptId: 'a2' });
  expect(easy.prompt()?.query).toEqual({ concept: 'observing' });
  easy.played.note('final');
  easy.show({ state: 's1', complete: true });
  expect(easy.prompt()?.query).toEqual({ concept: 'observing' });
  expect(easy.heard).toEqual(['puzzle-solved']);
  const hard = attempt(() => []);
  hard.played.note('final');
  hard.show({ state: 's1', complete: true });
  expect(hard.prompt()?.query.concept).toBe('puzzleSolved');
});

test('a hint the player asks for is answered, and the solve remembers it', () => {
  const probe = attempt(() => ['push', 'crate-home']);
  probe.show({ attemptId: 'a2', game: 'crates' });
  probe.played.note('push', true);
  probe.show({ state: 's1' });
  expect(probe.prompt()?.query.concept).toBe('puzzleHint');
  probe.played.note('push');
  probe.show({ state: 's2' });
  expect(probe.prompt()?.query).toEqual({ concept: 'observing' });
  probe.played.note('final push');
  probe.show({ state: 's3', complete: true });
  expect(probe.prompt()?.query['usedHint']).toBe(true);
});

test('switching attempts drops an uncommitted action and does not claim a restored solution', () => {
  const probe = attempt(() => ['pair-connected']);
  probe.played.note('connect');
  probe.show({ attemptId: 'a2' });
  probe.show({ state: 's1', complete: true });
  expect(probe.prompt()).toBeUndefined();
});

test('a hint explains its own accepted step, including a final one, without carrying over', () => {
  const notes: string[] = [];
  const probe = attempt(
    () => ['move'],
    ({ definition, before, action, after }) => {
      notes.push([definition, before, action, after].join(' '));
      return action === 'finish'
        ? 'The crate reached C4.'
        : 'Walk to C2 for a push.';
    }
  );
  probe.played.note('r', true);
  expect(probe.prompt()?.hintMessage).toBeUndefined();
  probe.show({ state: 's1' });
  expect(probe.prompt()?.hintMessage).toBe('Walk to C2 for a push.');
  probe.show({ state: 's0' });
  expect(probe.prompt()?.hintMessage).toBeUndefined();
  probe.played.note('l');
  probe.show({ state: 's2' });
  expect(probe.prompt()?.hintMessage).toBeUndefined();
  probe.played.note('r', true);
  probe.show({ attemptId: 'a2', state: 't1' });
  expect(probe.prompt()?.hintMessage).toBeUndefined();
  probe.played.note('finish', true);
  probe.show({ state: 't2', complete: true });
  expect(probe.prompt()?.hintMessage).toBe('The crate reached C4.');
  expect(notes).toEqual(['d1 s0 r s1', 'd1 t1 finish t2']);
  probe.show({ state: 't1', complete: false });
  expect(probe.prompt()?.hintMessage).toBeUndefined();
  probe.played.note('finish');
  probe.show({ state: 't2', complete: true });
  expect(probe.prompt()?.hintMessage).toBeUndefined();
});
