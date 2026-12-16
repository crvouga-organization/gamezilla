import { afterEach, expect, test } from 'bun:test';
import { usePlayNavigation } from '@libs/spaces-client-ts/game-stage-back';
import { ModeScreens } from '@libs/spaces-client-ts/mode-screens';
import { playNavigation } from '@libs/spaces-client-ts/play-navigation';
import {
  SpacesNavProvider,
  useSpacesNavBack,
} from '@libs/spaces-client-ts/spaces-nav-context';
import { renderWithI18n } from '@pkgs/bun-test-solid-client-ts/render';
import { ClockProvider } from '@pkgs/clock-client-ts/solid';
import { createHarnessClock } from '@pkgs/clock-shared-ts/harness-clock';
import { SampleAction } from '@pkgs/ui-evidence-client-ts/testing';
import { TaskContext } from '@pkgs/ui-semantic-client-ts/testing';

import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount(props: {
  gameId: string;
  action: 'abort' | 'resign';
  submit: () => Promise<void>;
  returnToSpaceScreen: () => void;
  finished?: () => boolean;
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
  const time = createHarnessClock();
  function Chrome() {
    const back = useSpacesNavBack();
    return <SampleAction run={() => back()?.()}>Back</SampleAction>;
  }
  return renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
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
  back();
  expect(submissions).toBe(1);
  expect(returns).toBe(0);
  pending.reject(new Error('Connection needed'));
  await screen.findByText('Connection needed');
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

for (const origin of ['menu', 'setup'] as const) {
  test(`every game returns to ${origin} only after play ends`, () => {
    const spec = playNavigation(origin);
    expect(spec.setup.back).toBe('menu');
    expect(spec.finished.back).toBe(origin);
    expect(spec.searching.stopped).toBe(origin);
    expect(spec.playing.back).toBe('confirming');
    expect(spec.confirming.back).toBe('cancel');
    expect(spec.confirming.confirm).toBe('submitting');
    expect(spec.submitting.failure).toBe('confirming');
    expect(spec.submitting.success).toBe('accepted');
    expect(spec.accepted.settled).toBe(origin);
    for (const state of [
      spec.locked,
      spec.playing,
      spec.confirming,
      spec.submitting,
      spec.accepted,
    ]) {
      expect(state.screen).toBe('play');
      expect(state.locked).toBe(true);
    }
  });
}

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
