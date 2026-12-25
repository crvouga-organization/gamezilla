import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@libs/game-session-client-ts/game-frame-empty';
import type { FrameBoard } from '@libs/game-session-client-ts/game-frame-play';
import type { FramePlay } from '@libs/game-session-client-ts/game-frame-view-types';
import { useFramePlay } from '@libs/game-session-client-ts/use-frame-play';
import { newGameSession } from '@libs/game-session-shared-ts/game-session-state';
import { cleanup, fireEvent, screen, within } from '@solidjs/testing-library';
import type { Accessor } from 'solid-js';
import { frameProps, mountFrame } from './frame-fixture';
import {
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';
import { shown } from './frame-place-fixture';

afterEach(cleanup);

const board: FrameBoard = {
  session: () => null,
  position: () => 'fixture:4',
  interactive: () => true,
  orientation: () => 'white',
};

function mountPlay(
  fixture: ReturnType<typeof pendingFrameModel>,
  overrides: {
    readonly canCancel?: () => boolean;
    readonly myId?: () => string;
  } = {}
) {
  let play: Accessor<FramePlay> = () => {
    throw new Error('not mounted');
  };
  const model = {
    ...fixture.model,
    canCancel: overrides.canCancel ?? (() => true),
    myId: overrides.myId ?? fixture.model.myId,
  };
  renderPendingFrame(() => {
    play = useFramePlay(model, board, () => true);
    return null;
  });
  return () => play();
}

test('a seated player in an active game is offered Resign and never Cancel game alongside it', () => {
  const fixture = pendingFrameModel();
  const vsBot = {
    ...newGameSession({
      id: 'bot-1',
      creator: 'alice',
      mode: 'vs-bot',
      position: 'fixture:4',
    }),
    status: 'active' as const,
    black: { kind: 'bot' as const, person: '' },
  };
  fixture.setCurrent(vsBot);
  const play = mountPlay(fixture);

  expect(play().canResign).toBe(true);
  expect(play().canCancel).toBe(false);

  fixture.setConnection('needed');
  expect(play().canResign).toBe(false);
  expect(play().heldResign).toBe(true);
  expect(play().canCancel).toBe(false);
});

test('a non-creator seated in a two-person active game before opening moves is offered Resign and not Cancel game', () => {
  const fixture = pendingFrameModel();
  const duel = {
    ...newGameSession({
      id: 'duel-1',
      creator: 'alice',
      mode: 'vs-human',
      position: 'fixture:4',
    }),
    status: 'active' as const,
    black: { kind: 'person' as const, person: 'bob' },
  };
  fixture.setCurrent(duel);
  fixture.setMySide('black');
  const bobPlay = mountPlay(fixture, {
    canCancel: () => false,
    myId: () => 'bob',
  });
  expect(bobPlay().canResign).toBe(true);
  expect(bobPlay().canCancel).toBe(false);
});

test('a creator who cannot resign still gets Cancel game during setup or while watching', () => {
  const fixture = pendingFrameModel();
  const setup = {
    ...newGameSession({
      id: 'setup-1',
      creator: 'alice',
      mode: 'vs-bot',
      position: 'fixture:4',
    }),
    status: 'configuring' as const,
    black: { kind: 'bot' as const, person: '' },
  };
  fixture.setCurrent(setup);
  const play = mountPlay(fixture);

  expect(play().canResign).toBe(false);
  expect(play().canCancel).toBe(true);

  fixture.setCurrent({ ...setup, status: 'active' });
  fixture.setMySide(null);
  expect(play().canResign).toBe(false);
  expect(play().canCancel).toBe(true);
});

test.each(['vs-bot', 'vs-human'] as const)(
  'wide %s play never shows both Resign and Cancel game inline',
  (mode) => {
    mountFrame(
      () =>
        frameProps({
          play: { ...FRAME_NO_PLAY, canResign: true, canCancel: true },
        }),
      1440,
      mode
    );
    const commands = screen.getByTestId('game-session-commands-inline');
    expect(within(commands).getAllByTestId('game-session-resign')).toHaveLength(
      1
    );
    expect(within(commands).queryByTestId('game-session-cancel')).toBeNull();
  }
);

test.each(['vs-bot', 'vs-human'] as const)(
  'phone %s menu never shows both Resign and Cancel game',
  (mode) => {
    mountFrame(
      () =>
        frameProps({
          play: { ...FRAME_NO_PLAY, canResign: true, canCancel: true },
        }),
      390,
      mode
    );
    fireEvent.click(screen.getByTestId('game-session-commands'));
    const menu = screen.getByTestId('game-session-stage-menu');
    expect(within(menu).getAllByTestId('game-session-resign')).toHaveLength(1);
    expect(within(menu).queryByTestId('game-session-cancel')).toBeNull();
  }
);

test('held Resign suppresses Cancel game so an offline player does not get a competing action', () => {
  mountFrame(
    () =>
      frameProps({
        play: {
          ...FRAME_NO_PLAY,
          canResign: false,
          heldResign: true,
          canCancel: true,
        },
      }),
    1440,
    'vs-bot'
  );
  expect(shown('play-bots-resign-held')).toBe(true);
  expect(shown('game-session-cancel')).toBe(false);
});

test('a watching creator who cannot resign still sees Cancel game', () => {
  mountFrame(
    () =>
      frameProps({
        viewerSide: null,
        play: { ...FRAME_NO_PLAY, canResign: false, canCancel: true },
      }),
    1440,
    'vs-human'
  );
  const commands = screen.getByTestId('game-session-commands-inline');
  expect(within(commands).getAllByTestId('game-session-cancel')).toHaveLength(
    1
  );
  expect(within(commands).queryByTestId('game-session-resign')).toBeNull();
});
