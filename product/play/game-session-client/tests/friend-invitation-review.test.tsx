import { afterEach, expect, test } from 'bun:test';
import { FRAME_NO_PLAY } from '@product/game-session-client/game-frame-empty';
import type { FrameSetupSeat } from '@product/game-session-client/game-frame-view-types';
import type { GameSessionInput } from '@product/game-session-shared/game-session-choice';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { hostSetup, mountFrame, setupProps, setupSeat, status } from './frame-fixture';

afterEach(cleanup);

function invited(side: FrameSetupSeat['side'], sideLabel: string) {
  return setupSeat(side, { kind: 'invitation', person: 'bob' }, 'Bob', {
    sideLabel,
    invitation: {
      mine: true,
      inviter: 'alice',
      inviterName: 'Alice',
      canAnswer: true,
      canRevoke: false,
    },
  });
}

function offer(white: boolean) {
  const host = (side: 'white' | 'black') =>
    setupSeat(side, { kind: 'person', person: 'alice' }, 'Alice', {
      host: true,
    });
  return setupProps({
    gameKey: 'table',
    title: 'Chess',
    viewerSide: null,
    play: FRAME_NO_PLAY,
    status: status({
      variant: 'Chess960',
      minutes: white ? 3 : 7,
      increment: white ? 2 : 11,
    }),
    setup: hostSetup({
      seats: white
        ? [invited('white', 'White'), host('black')]
        : [host('white'), invited('black', 'Black')],
      start: {
        reason: { kind: 'invitations', count: 1 },
        readiness: null,
        canStart: false,
        hostStarts: false,
      },
    }),
  });
}

function invitation() {
  const [session, update] = createSignal(offer(false));
  const sent: GameSessionInput[] = [];
  mountFrame(() => ({
    ...session(),
    onChoose: async (choice) => {
      sent.push(choice);
    },
  }));
  return { sent, update };
}

test('both answers describe the confirmed offer and an unchanged invitation takes one click', () => {
  const { sent } = invitation();
  for (const name of ['Accept', 'Decline']) {
    expect(screen.getByRole('button', { name })).toHaveAccessibleDescription(
      'Alice invites you to play Black. Chess960 · 7 min + 11 sec'
    );
  }
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(sent).toEqual([{ operation: 'accept', side: 'black' }]);
});

test('a stale answer for Black at 7+11 cannot accept White at 3+2', () => {
  const { sent, update } = invitation();
  const accept = screen.getByRole('button', { name: 'Accept' });
  update(offer(true));
  flush();
  fireEvent.click(accept);
  expect(sent).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
  const review = screen.getByRole('button', { name: 'Review changes' });
  expect(review).toHaveAccessibleDescription(/White.*3 min \+ 2 sec/);
  expect(review).toHaveAccessibleDescription(/Black.*7 min \+ 11 sec/);
  fireEvent.click(review);
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
  expect(sent).toEqual([{ operation: 'accept', side: 'white' }]);
});
