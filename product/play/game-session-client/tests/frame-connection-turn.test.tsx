import { expect, test } from 'bun:test';
import type { FrameBoard } from '@product/game-session-client/game-frame-play';
import type {
  FramePlay,
  FrameStatus,
} from '@product/game-session-client/game-frame-view-types';
import {
  useGameRecordEnding,
  useGameRecordLabel,
} from '@product/game-session-client/game-record-label';
import { useFrameStatus } from '@product/game-session-client/game-session-status';
import { useFramePlay } from '@product/game-session-client/use-frame-play';
import { frameSeatDeciding } from '@product/game-session-client/use-frame-seats';
import type { GameHistoryRecord } from '@product/game-session-client/use-game-records';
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

test('draw consent includes the proposer once and follows the current vote', () => {
  const fixture = pendingFrameModel();
  const frame = mount(fixture);
  const game: typeof fixture.initial = {
    ...fixture.initial,
    sides: ['white', 'black', 'red', 'blue'],
    black: { kind: 'person', person: 'bob' },
    red: { kind: 'person', person: 'carol' },
    blue: { kind: 'person', person: 'dan' },
    drawOfferedBy: 'bob',
    drawAcceptedBy: ['bob', 'carol'],
  };
  fixture.setCurrent(game);
  expect(frame.play().drawOfferer?.person).toBe('bob');
  expect(frame.play().drawVotes).toEqual({ agreed: 2, total: 4 });
  expect(frame.play().canAnswerDraw).toBe(true);
  fixture.setCurrent({ ...game, drawAcceptedBy: ['bob', 'carol', 'alice'] });
  expect(frame.play().drawVotes).toEqual({ agreed: 3, total: 4 });
  expect(frame.play().canAnswerDraw).toBe(false);
  fixture.setCurrent(fixture.initial);
  expect(frame.play().drawVotes).toBeUndefined();
  expect(frame.play().drawOfferer).toBeNull();
});

test('a game a departure ended early says so in its status and history', () => {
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
  const description = 'Ended early when a player resigned or left';
  renderPendingFrame(() => {
    const label = useGameRecordLabel();
    const ending = useGameRecordEnding();
    const status = useFrameStatus(fixture.model);
    expect(status()?.description).toBe(description);
    expect(label(record)).toBe(description);
    expect(ending(record)).toBe(description);
    expect(label({ ...record, reason: 'agreement' })).toBe(
      'Game drawn by agreement.'
    );
    expect(ending({ ...record, reason: 'timeout' })).toBe(
      'Ended early when a player ran out of time'
    );
    return null;
  });
});
