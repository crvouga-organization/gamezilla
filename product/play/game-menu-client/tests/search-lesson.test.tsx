import { expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { SessionState } from '@platform/ui-semantic-client/semantic-session';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { MultiplayerSearchingView } from '@product/game-matchmaking-client/multiplayer-searching-view';
import { PracticeBesidePlay } from '@product/game-menu-client/practice-beside-play';
import { games } from '@product/game-ui-client/fixtures/game-ids';
import {
  type LessonStep,
  ResultPractice,
} from '@product/how-to-play-client/lesson';
import {
  SpacesNavProvider,
  useSpacesNavBack,
} from '@product/spaces-client/spaces-nav-context';
import { createSignal, flush, Show } from 'solid-js';

const opening: LessonStep = {
  id: 'guided-opening',
  title: () => 'Advance a pawn',
  objective: () => 'Take the centre.',
  prompt: () => 'Move the pawn to e4.',
  mistakePrompt: () => 'Advance two squares.',
  success: () => 'Centre claimed.',
  initial: () => 'start',
  play: (_position, action) => (action === 'e4' ? 'done' : null),
  Board: (props) => (
    <>
      <SampleAction testId="e3" run={() => props.onAction('e3')}>
        e3
      </SampleAction>
      <SampleAction testId="e4" run={() => props.onAction('e4')}>
        e4
      </SampleAction>
    </>
  ),
};

const challenge = {
  ...opening,
  id: 'skill-check',
  challenge: () => 'Find the winning tactic.',
};

function mountWarmUp() {
  const { clock, timers } = createHarnessClock();
  const [seconds, setSeconds] = createSignal(35);
  const [active, setActive] = createSignal(true);
  const [blocked, setBlocked] = createSignal('');
  const [finished, setFinished] = createSignal<string[]>([]);
  const cancel = mock(() => undefined);
  let back: ReturnType<typeof useSpacesNavBack> | undefined;
  function Observer() {
    back = useSpacesNavBack();
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpacesNavProvider>
          <Observer />
          <PracticeBesidePlay
            gameId={games.chess}
            title="Chess"
            lesson={[opening, challenge]}
            progress={{
              completed: (id) => finished().includes(id),
              finish: (id) => setFinished((ids) => [...ids, id]),
            }}
          >
            <Show when={active()} fallback="Match ready">
              <MultiplayerSearchingView
                stage="searching"
                notices={null}
                offline={blocked() === 'offline'}
                devicePending={blocked() === 'pending'}
                cancel={cancel}
                search={{
                  players: 2,
                  gameName: 'Chess',
                  gameId: games.chess,
                  timeControl: '3d',
                  seconds: seconds(),
                  watching: blocked() === 'watching',
                }}
              />
            </Show>
          </PracticeBesidePlay>
        </SpacesNavProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const open = () => view.getByRole('button', { name: /Warm up/ }).click();
  return {
    view,
    open,
    cancel,
    finished,
    back: () => back?.()?.(),
    setSeconds,
    setBlocked,
    setActive,
  };
}

test('search keeps running through a lesson, its feedback, and the return to the same queue', () => {
  const session = mountWarmUp();
  const { view } = session;
  try {
    session.open();
    view.getByTestId('e3').click();
    session.setSeconds(36);
    flush();
    expect(view.getByTestId('practice-prompt')).toHaveTextContent(
      'Advance two squares.'
    );
    view.getByTestId('e4').click();
    expect(session.finished()).toEqual(['guided-opening']);
    view.getByRole('button', { name: 'Back to search' }).click();
    expect(view.getByTestId('multiplayer-waiting')).toHaveTextContent(
      '36 seconds'
    );
    expect(document.activeElement).toBe(
      view.getByTestId('multiplayer-warm-up')
    );
    session.open();
    expect(view.getByTestId('practice-prompt')).toHaveTextContent(
      'Find the winning tactic'
    );
    session.back();
    flush();
    expect(view.getByTestId('multiplayer-waiting')).toBeVisible();
    expect(session.cancel).not.toHaveBeenCalled();
  } finally {
    view.unmount();
  }
});

test('a warm-up cannot cover the match or remain open on a device no longer searching', () => {
  const session = mountWarmUp();
  const { view } = session;
  try {
    for (const reason of ['offline', 'watching', 'pending']) {
      session.open();
      expect(view.getByTestId('practice-prompt')).toBeVisible();
      session.setBlocked(reason);
      flush();
      expect(view.queryByTestId('practice-prompt')).toBeNull();
      expect(view.queryByRole('button', { name: /Warm up/ })).toBeNull();
      session.setBlocked('');
      flush();
    }
    session.open();
    session.setActive(false);
    flush();
    expect(view.getByText('Match ready')).toBeVisible();
    expect(view.queryByTestId('practice-prompt')).toBeNull();
    expect(session.finished()).toEqual([]);
    expect(session.cancel).not.toHaveBeenCalled();
  } finally {
    view.unmount();
  }
});

function mountResultPractice() {
  const { clock, timers } = createHarnessClock();
  const [mode, setMode] = createSignal('');
  const [gameId, setGameId] = createSignal('local-game');
  const finish = mock(() => undefined);
  let back: ReturnType<typeof useSpacesNavBack> | undefined;
  function Observer() {
    back = useSpacesNavBack();
    return null;
  }
  const view = renderWithI18n(() => (
    <ClockProvider clock={clock} timers={timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpacesNavProvider>
          <Observer />
          <SessionState
            value={{
              get readOnly() {
                return mode() === 'reader';
              },
              get paused() {
                return mode() === 'paused';
              },
              get following() {
                return mode() === 'following';
              },
              content: null,
            }}
          >
            <PracticeBesidePlay
              gameId={gameId()}
              title="Game"
              lesson={[opening, challenge]}
              progress={{ completed: () => true, finish }}
            >
              <ResultPractice
                step={mode() === 'missing' ? 'unknown' : challenge.id}
                label="Try again"
              />
            </PracticeBesidePlay>
          </SessionState>
        </SpacesNavProvider>
      </TaskContext>
    </ClockProvider>
  ));
  return { view, setMode, setGameId, finish, goBack: () => back?.()?.() };
}

test('a result can revisit a completed skill and return by Back without changing progress', () => {
  const { view, setMode, setGameId, finish, goBack } = mountResultPractice();
  try {
    for (const condition of ['reader', 'paused', 'following', 'missing']) {
      setMode(condition);
      flush();
      expect(view.queryByTestId('result-practice')).toBeNull();
    }
    setMode('');
    flush();
    view.getByTestId('result-practice').click();
    expect(view.getByTestId('practice-prompt')).toHaveTextContent(
      'Find the winning tactic.'
    );
    goBack();
    flush();
    expect(document.activeElement).toBe(view.getByTestId('result-practice'));
    view.getByTestId('result-practice').click();
    setGameId('other-game');
    flush();
    expect(view.queryByTestId('practice-prompt')).toBeNull();
    expect(finish).not.toHaveBeenCalled();
  } finally {
    view.unmount();
  }
});
