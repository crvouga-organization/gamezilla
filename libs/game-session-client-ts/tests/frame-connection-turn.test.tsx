import { expect, test } from 'bun:test';
import type { FrameBoard } from '@libs/game-session-client-ts/game-frame-play';
import { gameSessionDrawReason } from '@libs/game-session-client-ts/game-frame-result';
import type {
  FramePlay,
  FrameStatus,
} from '@libs/game-session-client-ts/game-frame-view-types';
import {
  useGameRecordEnding,
  useGameRecordLabel,
} from '@libs/game-session-client-ts/game-record-label';
import { useFrameStatus } from '@libs/game-session-client-ts/game-session-status';
import { useFramePlay } from '@libs/game-session-client-ts/use-frame-play';
import { frameSeatDeciding } from '@libs/game-session-client-ts/use-frame-seats';
import type { GameHistoryRecord } from '@libs/game-session-client-ts/use-game-records';
import type { Accessor } from 'solid-js';
import {
  pendingFrameModel,
  renderPendingFrame,
} from './frame-pending-status-fixture';

const board: FrameBoard = {
  session: () => null,
  position: () => 'fixture:4',
  interactive: () => true,
  orientation: () => 'white',
};

function mount(fixture: ReturnType<typeof pendingFrameModel>) {
  let play: Accessor<FramePlay> = () => {
    throw new Error('not mounted');
  };
  let status: Accessor<FrameStatus | null> = () => null;
  renderPendingFrame(() => {
    play = useFramePlay(fixture.model, board, () => true);
    status = useFrameStatus(fixture.model);
    return null;
  });
  return { play: () => play(), status: () => status() };
}

// regression: frame-offline-claims-your-move
test('while the connection is needed or a move waits, nothing claims the move or offers resign or draw', () => {
  const fixture = pendingFrameModel();
  const frame = mount(fixture);
  const deciding = () =>
    frameSeatDeciding(fixture.initial, 'white', fixture.model);
  expect(deciding()).toBe(true);
  expect(frame.status()?.actor).toBe('viewer');
  expect(frame.play().canResign).toBe(true);
  for (const held of ['needed', 'waiting'] as const) {
    fixture.setConnection(held);
    expect(deciding()).toBe(false);
    expect(frame.status()?.actor).toBe('none');
    expect(frame.play().canResign).toBe(false);
    expect(frame.play().canOfferDraw).toBe(false);
    expect(frameSeatDeciding(fixture.initial, 'black', fixture.model)).toBe(
      false
    );
  }
  for (const free of ['offline-local', 'online'] as const) {
    fixture.setConnection(free);
    expect(deciding()).toBe(true);
    expect(frame.status()?.actor).toBe('viewer');
    expect(frame.play().canResign).toBe(true);
  }
});

test('a watcher is never held by the connection', () => {
  const fixture = pendingFrameModel();
  fixture.setMySide(null);
  fixture.setConnection('needed');
  expect(frameSeatDeciding(fixture.initial, 'white', fixture.model)).toBe(true);
});

test('a finished game withdraws the draw offer together with resigning', () => {
  const fixture = pendingFrameModel();
  const person = {
    ...fixture.initial,
    black: { kind: 'person', person: 'bob' },
  } as const;
  fixture.setCurrent(person);
  const frame = mount(fixture);
  expect(frame.play().canResign).toBe(true);
  expect(frame.play().canOfferDraw).toBe(true);
  fixture.setCurrent({ ...person, status: 'completed' });
  expect(frame.play().canResign).toBe(false);
  expect(frame.play().canOfferDraw).toBe(false);
  expect(frame.play().heldOfferDraw).toBe(false);
});

test('a departure draw covers both leaving and removal in the result, status and history', () => {
  const fixture = pendingFrameModel();
  const reason = 'participant withdrew';
  const game = {
    ...fixture.initial,
    status: 'completed',
    outcome: 'draw',
    outcomeReason: reason,
  } as const;
  fixture.setCurrent(game);
  const record: GameHistoryRecord = {
    id: game.id,
    position: game.fen,
    result: 'draw',
    participants: [],
    winners: [],
    reason,
    moves: [],
    setup: null,
    hand: null,
    endedAt: null,
    matched: false,
  };
  const description = 'Game drawn because a player left or was removed.';
  renderPendingFrame(() => {
    const label = useGameRecordLabel();
    const ending = useGameRecordEnding();
    const status = useFrameStatus(fixture.model);
    expect(status()?.description).toBe(description);
    expect(gameSessionDrawReason(game)).toBe(
      'Drawn because a player left or was removed.'
    );
    expect(label(record)).toBe(description);
    expect(ending(record)).toBe('Drawn when a player left or was removed');
    expect(label({ ...record, reason: 'agreement' })).toBe(
      'Game drawn by agreement.'
    );
    expect(ending({ ...record, reason: 'timeout' })).toBe('Drawn on time');
    return null;
  });
});
