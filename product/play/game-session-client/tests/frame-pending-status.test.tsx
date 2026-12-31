import { expect, test } from 'bun:test';
import {
  FrameErrorView,
  FrameStatusView,
} from '@product/game-session-client/game-frame-status-view';
import {
  gameSessionCanMove,
  livePlayerSide,
} from '@product/game-session-client/game-session-can-move';
import { useFrameStatus } from '@product/game-session-client/game-session-status';
import { frameSeatDeciding } from '@product/game-session-client/use-frame-seats';
import type { GameSession } from '@product/game-session-shared/game-session-state';
import { screen } from '@solidjs/testing-library';
import {
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';

const live = { live: () => true };
test('waiting seats may plan but cannot submit or act during review', () => {
  const fixture = pendingFrameModel();
  fixture.setMySide('black');
  expect(livePlayerSide(fixture.model, live)).toBe('black');
  expect(gameSessionCanMove(fixture.model, live)).toBe(false);
  expect(livePlayerSide(fixture.model, { live: () => false })).toBeNull();
  fixture.setConnection('needed');
  expect(livePlayerSide(fixture.model, live)).toBeNull();
  fixture.setMySide(null);
  fixture.setConnection('online');
  expect(livePlayerSide(fixture.model, live)).toBeNull();
});

test('the shared board hands control to the local side only during live play', () => {
  const fixture = pendingFrameModel();
  fixture.setCurrent({ ...fixture.initial, turn: 'black' });
  expect(livePlayerSide(fixture.model, live)).toBe('black');
  expect(gameSessionCanMove(fixture.model, live)).toBe(true);
  expect(gameSessionCanMove(fixture.model, { live: () => false })).toBe(false);
  fixture.setMySide(null);
  expect(gameSessionCanMove(fixture.model, live)).toBe(false);
});

function mount(fixture: ReturnType<typeof pendingFrameModel>) {
  return renderPendingFrame(() => {
    const status = useFrameStatus(fixture.model);
    return (
      <>
        <FrameStatusView status={status()} />
        <FrameErrorView text={fixture.model.error()} />
      </>
    );
  });
}

// regression: game-frame-pending-turn-contradiction
test('a deferred choice replaces the own-turn prompt until success without editing the position', async () => {
  const fixture = pendingFrameModel();
  mount(fixture);
  const status = () => screen.getByTestId('game-session-status');
  expect(status()).toHaveTextContent('Your turn.');
  const completion = Promise.withResolvers<void>();
  const request = fixture.submit(completion.promise);
  expect(gameSessionCanMove(fixture.model, live)).toBe(false);
  expect(livePlayerSide(fixture.model, live)).toBe('white');
  expect(status()).toHaveTextContent('Sending choice…');
  expect(status()).not.toHaveTextContent('Your turn.');
  expect(status().closest('[data-emphasis="yours"]')).toBeNull();
  expect(status().closest('[data-spoken-only="true"]')).toBeNull();
  expect(frameSeatDeciding(fixture.initial, 'white', fixture.model)).toBe(
    false
  );
  expect(fixture.model.current()).toBe(fixture.initial);
  completion.resolve();
  await request;
  expect(status()).toHaveTextContent('Your turn.');
  expect(status()).not.toHaveTextContent('Sending choice…');
  expect(gameSessionCanMove(fixture.model, live)).toBe(true);
  expect(frameSeatDeciding(fixture.initial, 'white', fixture.model)).toBe(true);
  expect(fixture.model.current()).toBe(fixture.initial);
});

test('a refused choice restores the own-turn cue and retry eligibility with the same position', async () => {
  const fixture = pendingFrameModel();
  mount(fixture);
  const completion = Promise.withResolvers<void>();
  const request = fixture.submit(completion.promise);
  expect(screen.getByTestId('game-session-status')).not.toHaveTextContent(
    'Your turn.'
  );
  completion.reject(new Error('The host refused this choice. Try again.'));
  await request;
  expect(screen.getByTestId('game-session-error')).toHaveTextContent(
    'Try again.'
  );
  expect(screen.getByTestId('game-session-status')).toHaveTextContent(
    'Your turn.'
  );
  expect(gameSessionCanMove(fixture.model, live)).toBe(true);
  expect(frameSeatDeciding(fixture.initial, 'white', fixture.model)).toBe(true);
  expect(fixture.model.current()).toBe(fixture.initial);
});

test('pending suppresses only the submitting viewer seat, including simultaneous choices', async () => {
  const fixture = pendingFrameModel();
  const game = { ...fixture.initial, awaiting: ['white', 'black'] as const };
  const simultaneous = { ...game, awaiting: [...game.awaiting] };
  const completion = Promise.withResolvers<void>();
  const request = fixture.submit(completion.promise);
  expect(frameSeatDeciding(simultaneous, 'white', fixture.model)).toBe(false);
  expect(frameSeatDeciding(simultaneous, 'black', fixture.model)).toBe(true);
  fixture.setMySide(null);
  expect(frameSeatDeciding(simultaneous, 'white', fixture.model)).toBe(true);
  expect(frameSeatDeciding(simultaneous, 'black', fixture.model)).toBe(true);
  expect(
    frameSeatDeciding(
      { ...simultaneous, status: 'completed' },
      'white',
      fixture.model
    )
  ).toBe(false);
  completion.resolve();
  await request;
});

test('a player returning during simultaneous choices is only prompted after reclaim', () => {
  const fixture = pendingFrameModel();
  const game: GameSession = {
    ...fixture.initial,
    sides: ['white', 'black', 'red'],
    awaiting: ['white', 'black'],
  };
  fixture.setCurrent({ ...game, standIns: ['white'] });
  mount(fixture);
  const status = () => screen.getByTestId('game-session-status');
  expect(status()).not.toHaveTextContent('Make yours');
  expect(status().closest('[data-emphasis="yours"]')).toBeNull();
  fixture.setCurrent(game);
  expect(status()).toHaveTextContent('Make yours on the board.');
});
