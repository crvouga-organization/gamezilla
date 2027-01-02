import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import type { Message } from '@platform/message-shared/message';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { MatchReactions } from '@product/game-matchmaking-client/match-reactions';
import { usePlayingRoom } from '@product/game-matchmaking-client/use-multiplayer-data';
import {
  MatchReaction,
  ReactToMatch,
} from '@product/game-session-shared/simulation-match-input';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

function mount({ connected: first = true } = {}) {
  const time = createHarnessClock();
  const [phase, setPhase] = createSignal<'turn' | 'waiting' | 'finished'>(
    'turn'
  );
  const [connected, setConnected] = createSignal(first);
  const sent: Message[] = [];
  const listeners = new Set<(message: Message) => void>();
  const channel = {
    send(message: Message) {
      sent.push(message);
      return 'signal:1';
    },
    watch(listener: (message: Message) => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <TaskContext viewport={{ width: 390, height: 844 }}>
        <MatchReactions
          me="alice"
          live={connected() ? channel : null}
          phase={phase()}
        />
      </TaskContext>
    </ClockProvider>
  ));
  flush();
  return {
    sent,
    time,
    setPhase,
    setConnected,
    receive(from: string) {
      for (const listener of listeners)
        listener(MatchReaction({ from, id: 'thanks' }));
      flush();
    },
  };
}
function press(id: string) {
  fireEvent.click(screen.getByTestId(id));
  flush();
}

test('one press clears the current reaction and muted phrases never replay', () => {
  const { receive, time } = mount();
  receive('bob');
  expect(screen.getByTestId('match-react')).toHaveTextContent('Thanks');
  press('match-mute');
  expect(screen.queryByText('Thanks')).toBeNull();
  receive('bob');
  press('match-mute');
  expect(screen.getByTestId('match-react')).toHaveTextContent('React');
  receive('bob');
  time.clock.advance(4_000);
  flush();
  expect(screen.getByTestId('match-react')).toHaveTextContent('React');
});

test('the buttons hold their place while the room connects, and work once it has', () => {
  const { sent, setConnected } = mount({ connected: false });
  const react = screen.getByTestId('match-react');
  expect(react).toBeDisabled();

  setConnected(true);
  flush();

  expect(screen.getByTestId('match-react')).toBe(react);
  expect(react).not.toBeDisabled();
  press('match-react');
  press('react-well-played');
  expect(sent).toEqual([ReactToMatch('well-played')]);
});

test('the picker sends only an id and closes without changing the board', () => {
  const { sent } = mount();
  press('match-react');
  press('react-well-played');
  expect(sent).toEqual([ReactToMatch('well-played')]);
  expect(screen.queryByTestId('react-well-played')).toBeNull();
});

test('the picker respects the turn, cooldown and separate sign-off', () => {
  const { time, setPhase, sent } = mount();
  setPhase('waiting');
  flush();
  press('match-react');
  const thanks = () => screen.getByTestId('react-thanks');
  expect(thanks()).toBeDisabled();
  setPhase('turn');
  flush();
  for (let i = 0; i < 3; i++) {
    expect(thanks()).toBeEnabled();
    press('react-thanks');
    press('match-react');
    expect(thanks()).toBeDisabled();
    time.clock.advance(12_000);
    flush();
  }
  expect(thanks()).toBeDisabled();
  setPhase('finished');
  flush();
  expect(thanks()).toBeEnabled();
  press('react-thanks');
  press('match-react');
  expect(thanks()).toBeDisabled();
  expect(sent).toHaveLength(4);
});

test('the existing match stays connected briefly, but a saved result never opens a room', () => {
  const time = createHarnessClock();
  const [outcome, finish] = createSignal<'ongoing' | 'white'>('ongoing');
  const Current = () => {
    const id = usePlayingRoom(() => ({ id: 'current', outcome: outcome() }));
    const saved = usePlayingRoom(() => ({
      id: 'historical',
      outcome: 'white',
    }));
    return (
      <>
        {id() ?? 'closed'} {saved() ?? 'offline'}
      </>
    );
  };
  const { container } = renderWithI18n(() => (
    <ClockProvider clock={time.clock} timers={time.timers}>
      <Current />
    </ClockProvider>
  ));
  flush();
  expect(container).toHaveTextContent('current offline');
  finish('white');
  flush();
  time.clock.advance(9_999);
  flush();
  expect(container).toHaveTextContent('current offline');
  time.clock.advance(1);
  flush();
  expect(container).toHaveTextContent('closed offline');
});
