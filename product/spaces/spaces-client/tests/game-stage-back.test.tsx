import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider, type FramePort } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { SampleAction } from '@platform/ui-evidence-client/testing';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { usePlayNavigation } from '@product/spaces-client/game-stage-back';
import { ModeScreens } from '@product/spaces-client/mode-screens';
import {
  SpacesNavProvider,
  useSpacesNavBack,
} from '@product/spaces-client/spaces-nav-context';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { paintedFrame } from './painted-frame';

afterEach(cleanup);

function mount(props: {
  gameId: string;
  action: 'abort' | 'resign';
  submit: () => Promise<void>;
  returnToSpaceScreen: () => void;
  finished?: () => boolean;
  frame?: FramePort;
  time?: ReturnType<typeof createHarnessClock>;
}) {
  function Board() {
    const navigation = usePlayNavigation(
      () =>
        props.finished?.()
          ? { phase: 'finished', id: props.gameId }
          : {
              phase: 'playing',
              id: props.gameId,
              action: props.action,
              submit: props.submit,
            },
      { menu: props.returnToSpaceScreen, close: props.returnToSpaceScreen }
    );
    return (
      <ModeScreens
        navigation={navigation}
        setup={() => null}
        play={() => null}
      />
    );
  }
  const time = props.time ?? createHarnessClock();
  function Chrome() {
    const back = useSpacesNavBack();
    return <SampleAction run={() => back()?.()}>Back</SampleAction>;
  }
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={props.frame}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpacesNavProvider>
          <Chrome />
          <Board />
        </SpacesNavProvider>
      </TaskContext>
    </ClockProvider>
  ));
}

const back = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
const confirm = () => fireEvent.click(screen.getByTestId('game-back-confirm'));

test('an unanswered resignation stays on the board, a refusal retries there, and only success goes back', async () => {
  const [finished, setFinished] = createSignal(false);
  let submissions = 0;
  let returns = 0;
  const pending = Promise.withResolvers<void>();
  mount({
    gameId: 'quoridor-bot',
    finished,
    action: 'resign',
    submit: () => (++submissions === 1 ? pending.promise : Promise.resolve()),
    returnToSpaceScreen: () => {
      returns++;
    },
  });
  back();
  confirm();
  expect(submissions).toBe(1);
  expect(returns).toBe(0);
  pending.reject(new Error('Connection needed'));
  await screen.findByText(
    'The game is still going. Check your connection and try again.'
  );
  expect(screen.queryByText('Connection needed')).toBeNull();
  expect(returns).toBe(0);
  confirm();
  await Promise.resolve();
  await Promise.resolve();
  expect(submissions).toBe(2);
  flush();
  expect(returns).toBe(0);
  setFinished(true);
  flush();
  expect(returns).toBe(1);
});

test('Back dismisses a pending resignation without repeating it or navigating on a late reply', async () => {
  const pending = Promise.withResolvers<void>();
  let submissions = 0;
  let returns = 0;
  mount({
    gameId: 'pending',
    action: 'resign',
    submit: () => {
      submissions++;
      return pending.promise;
    },
    returnToSpaceScreen: () => {
      returns++;
    },
  });
  back();
  confirm();
  back();
  expect(screen.queryByTestId('game-back-confirm')).toBeNull();
  pending.resolve();
  await pending.promise;
  flush();
  expect(submissions).toBe(1);
  expect(returns).toBe(0);
  back();
  expect(screen.getByTestId('game-back-confirm')).toBeDefined();
});

test('a confirmation from the previous game cannot resign a rematch', () => {
  const [id, setId] = createSignal('first');
  const submitted: string[] = [];
  mount({
    get gameId() {
      return id();
    },
    action: 'resign',
    submit: async () => {
      submitted.push(id());
    },
    returnToSpaceScreen: () => undefined,
  });
  back();
  expect(screen.getByTestId('game-back-confirm')).toBeDefined();
  setId('rematch');
  flush();
  expect(screen.queryByTestId('game-back-confirm')).toBeNull();
  back();
  fireEvent.click(screen.getByTestId('game-back-stay'));
  expect(submitted).toEqual([]);
});

test('an acknowledged abort cannot dismiss a rematch that replaced the board', async () => {
  const [id, setId] = createSignal('first');
  const pending = Promise.withResolvers<void>();
  let returns = 0;
  mount({
    get gameId() {
      return id();
    },
    action: 'abort',
    submit: () => pending.promise,
    returnToSpaceScreen: () => {
      returns++;
    },
    finished: () => id() === 'second',
  });
  back();
  confirm();
  setId('second');
  flush();
  pending.resolve();
  await pending.promise;
  flush();
  expect(returns).toBe(0);
  expect(screen.queryByTestId('game-back-confirm')).toBeNull();
});

test('abort confirm paints the dialog before resigning', () => {
  const time = createHarnessClock();
  const frames = paintedFrame();
  let submissions = 0;
  mount({
    gameId: 'round',
    action: 'abort',
    submit: () => {
      submissions += 1;
      return Promise.resolve();
    },
    returnToSpaceScreen: () => undefined,
    frame: frames.port,
    time,
  });
  back();
  confirm();
  flush();
  expect(submissions).toBe(0);

  frames.paint();
  time.clock.advance(0);
  flush();
  expect(submissions).toBe(1);
});

test('a move that makes abort unavailable cannot silently turn confirmation into resignation', () => {
  const [action, setAction] = createSignal<'abort' | 'resign'>('abort');
  const sent: string[] = [];
  mount({
    gameId: 'same-round',
    get action() {
      return action();
    },
    submit: async () => {
      sent.push(action());
    },
    returnToSpaceScreen: () => undefined,
  });
  back();
  expect(screen.getByTestId('game-back-confirm').textContent).toContain(
    'Abort'
  );
  setAction('resign');
  flush();
  expect(screen.queryByTestId('game-back-confirm')).toBeNull();
  back();
  expect(screen.getByTestId('game-back-confirm').textContent).toContain(
    'Resign'
  );
  expect(sent).toEqual([]);
});

test('going back from a board that does not require confirmation returns immediately without a dialog', () => {
  let returns = 0;
  mount({
    gameId: 'puzzle-1',
    action: 'resign',
    finished: () => true,
    submit: async () => undefined,
    returnToSpaceScreen: () => {
      returns++;
    },
  });
  back();
  flush();
  expect(returns).toBe(1);
  expect(screen.queryByTestId('game-back-confirm')).toBeNull();
  expect(screen.queryByTestId('game-back-stay')).toBeNull();
});

// regression: opening-a-setup-freezes-the-page
test('a mode answers Back before its screen is built, and play then replaces the setup without a gap', () => {
  const time = createHarnessClock();
  const frame = paintedFrame();
  const [playing, setPlaying] = createSignal(false);
  let returns = 0;
  function Mode() {
    const navigation = usePlayNavigation(
      () =>
        playing() ? { phase: 'finished', id: 'match-1' } : { phase: 'setup' },
      {
        menu: () => {
          returns += 1;
        },
      }
    );
    return (
      <ModeScreens
        navigation={navigation}
        setup={() => <SampleAction run={() => undefined}>Ready</SampleAction>}
        play={() => <SampleAction run={() => undefined}>Resign</SampleAction>}
      />
    );
  }
  function Chrome() {
    const goBack = useSpacesNavBack();
    return <SampleAction run={() => goBack()?.()}>Back</SampleAction>;
  }
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers} frame={frame.port}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <SpacesNavProvider>
          <Chrome />
          <Mode />
        </SpacesNavProvider>
      </TaskContext>
    </ClockProvider>
  ));
  const shown = (name: string) => screen.queryByRole('button', { name });
  expect(shown('Ready')).toBeNull();
  back();
  expect(returns).toBe(1);

  frame.paint();
  time.clock.advance(0);
  flush();
  expect(shown('Ready')).not.toBeNull();

  setPlaying(true);
  flush();
  expect(shown('Ready')).toBeNull();
  expect(shown('Resign')).not.toBeNull();
});
