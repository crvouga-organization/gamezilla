import { afterEach, expect, test } from 'bun:test';
import { waitingPeople } from '@product/game-session-client/waiting-friend';
import { cleanup, screen } from '@solidjs/testing-library';
import { mountFrame, setupProps } from './frame-fixture';

afterEach(cleanup);

const names = new Map([
  ['alice', 'Alice'],
  ['bob', 'Bob'],
]);

function waiting(hostAway: boolean, goal?: string) {
  mountFrame(() =>
    setupProps({
      phase: 'none',
      setup: null,
      status: null,
      canCreate: false,
      goal,
      waiting: waitingPeople({ host: 'alice', me: 'bob', hostAway, names }),
    })
  );
  return {
    host: screen.getByTestId('game-session-waiting-host').textContent,
    you: screen.getByTestId('game-session-waiting-you').textContent,
  };
}

// regression: waiting-friend-sees-empty-page
test('a waiting friend sees the host, their own place, what happens next and how to play', () => {
  const { host, you } = waiting(false, 'Line up four discs.');
  expect(host).toContain('Alice');
  expect(host).toContain('Starts the game');
  expect(you).toContain('Bob');
  expect(you).toContain('Waiting to join');
  expect(document.body.textContent).toContain(
    'Waiting for the host to start a game.'
  );
  expect(document.body.textContent).toContain(
    'The seats appear here as soon as they do.'
  );
  expect(screen.getByTestId('game-session-waiting-goal').textContent).toContain(
    'Line up four discs.'
  );
});

test('a waiting friend is told when the host is away', () => {
  const { host, you } = waiting(true);
  expect(host).toContain('Away');
  expect(you).not.toContain('Away');
  expect(screen.queryByTestId('game-session-waiting-goal')).toBeNull();
});

test('nobody is listed as the host until the host is known', () => {
  for (const host of [null, 'bob'])
    expect(
      waitingPeople({ host, me: 'bob', hostAway: true, names }).map(
        ({ person, away }) => ({ person, away })
      )
    ).toEqual([{ person: 'bob', away: false }]);
});
