import { afterEach, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { GameSessionScreenViewProps } from '@product/game-session-client/game-session-screen-view';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { frameProps, mountFrame } from './frame-fixture';

afterEach(cleanup);

function entryProps(
  over: Partial<GameSessionScreenViewProps> = {}
): GameSessionScreenViewProps {
  return frameProps({
    phase: 'none',
    status: null,
    viewerSide: null,
    play: FRAME_NO_PLAY,
    record: null,
    ...over,
  });
}

// regression: play-friend-entry-unexplained
test('Play a Friend submits chosen settings in one action', () => {
  const chosen: unknown[] = [];
  mountFrame(() =>
    entryProps({
      canCreate: true,
      entry: { clock: true, local: true, levels: [] },
      onChallenge: async (person, input) => {
        chosen.push({ person, input });
      },
    })
  );
  expect(screen.getByTestId('play-friend-mode').textContent).toContain(
    'Play with friends'
  );
  fireEvent.click(screen.getByTestId('friend-time'));
  fireEvent.click(screen.getByTestId('friend-time-3+2'));
  fireEvent.click(screen.getByTestId('friend-device'));
  fireEvent.click(screen.getByTestId('friend-device-local'));
  fireEvent.click(screen.getByTestId('game-session-create'));
  expect(chosen).toEqual([
    { person: undefined, input: { local: true, minutes: 3, increment: 2 } },
  ]);
});

test('someone who cannot open a table is told the host does, and is offered no command', () => {
  mountFrame(() => entryProps({ canCreate: false }));
  expect(screen.getByTestId('play-friend-mode')).toBeDefined();
  expect(screen.queryByTestId('game-session-create')).toBeNull();
  expect(document.body.textContent).toContain(
    'Waiting for the host to start a game.'
  );
});

test('Play a Friend lists the other people in the space, each one press from a game with them', () => {
  const challenged: string[] = [];
  const chosen: GameSessionInput[] = [];
  mountFrame(() =>
    entryProps({
      canCreate: true,
      opponents: [
        { person: 'bob-id', plainName: 'bob', disabled: false },
        { person: 'carol-id', plainName: 'carol', disabled: false },
      ],
      onChallenge: async (person) => {
        if (person) challenged.push(person);
      },
      onChoose: async (input) => {
        chosen.push(input);
      },
    })
  );
  const people = screen.getAllByTestId('play-friend-challenge');
  expect(people.map((row) => row.textContent)).toEqual([
    expect.stringContaining('bob'),
    expect.stringContaining('carol'),
  ]);
  fireEvent.click(present(people[1], 'carol challenge row'));
  expect(challenged).toEqual(['carol-id']);
  expect(chosen).toEqual([]);
  expect(screen.getByTestId('game-session-create').textContent).toBe(
    'Open table for anyone here'
  );
});

test('alone in the space, the host can invite a friend', () => {
  mountFrame(() => entryProps({ canCreate: true, opponents: [] }));
  expect(screen.getByTestId('play-friend-nobody').textContent).toContain(
    'Invite a friend'
  );
  expect(screen.queryByTestId('play-friend-challenge')).toBeNull();
});

test('someone who cannot open a table is shown nobody to invite', () => {
  mountFrame(() =>
    entryProps({
      canCreate: false,
      opponents: [{ person: 'bob-id', plainName: 'bob', disabled: false }],
    })
  );
  expect(screen.queryByTestId('play-friend-opponents')).toBeNull();
});
