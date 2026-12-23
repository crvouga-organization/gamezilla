import { expect, test } from 'bun:test';
import { operateGameSessionControls } from '@libs/game-session-harness-ts/game-session-controls';
import { newGameSession } from '@libs/game-session-shared-ts/game-session-state';
import { fakeProductHarness } from './fake-product-harness';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function drawOfferProbe(answer: 'accepted' | 'refused', settled: number) {
  return {
    current: {
      ...newGameSession({
        id: 'game-1',
        creator: 'alice',
        position: START_FEN,
      }),
      status: 'active',
      ready: ['white', 'black'],
    },
    history: [],
    myId: 'alice',
    members: ['alice', 'bob'],
    mySide: 'white',
    waiting: false,
    privateSetup: null,
    ownHand: null,
    ownCommitment: null,
    cancelledId: null,
    away: {},
    error: answer === 'refused' && settled > 0 ? 'offer refused' : '',
    connected: true,
    settled,
    displayFen: START_FEN,
    reviewPly: 0,
    live: true,
    gates: { play: true, cancel: true },
    receipt: { request: '', reason: '', pending: false },
  };
}

function drawOfferMenu(answer: 'accepted' | 'refused') {
  let place = 'commands';
  let settled = 0;
  const taps: string[] = [];
  const visible = (id: string) =>
    id === 'game-session-content' ||
    (place === 'commands' &&
      ['game-session-offer', 'game-session-resume'].includes(id));

  const render = () => {
    if (settled > 0 && answer === 'accepted') place = 'stage';
  };
  const ui = {
    get: (id: string) => ({
      layout: () => Promise.resolve(null),
      isVisible: () => Promise.resolve(visible(id)),
      attribute: (name: string) =>
        Promise.resolve(name === 'data-place' ? place : null),
      text: () =>
        Promise.resolve(JSON.stringify(drawOfferProbe(answer, settled))),
      tap: () => {
        taps.push(id);
        if (!visible(id))
          return Promise.reject(
            new Error(
              `${id} is covered by the game-session-stage-menu ModalScrim`
            )
          );
        if (id === 'game-session-offer') settled++;
        if (id === 'game-session-resume') place = 'stage';
        return Promise.resolve();
      },
      expect: {
        hidden: () =>
          new Promise<void>((resolve) => {
            render();
            expect(visible(id)).toBe(false);

            resolve();
          }),
      },
    }),
    snapshotHtml: () => Promise.resolve(null),
  };
  const s = fakeProductHarness({
    actors: new Map([['alice', { ui }]]),
    session: {
      waitForIdle: () => {
        render();
        return Promise.resolve();
      },
    },
  });
  return { s, taps, place: () => place };
}

// regression: draw-offer-menu-covers-back
test.each(['accepted', 'refused'] as const)(
  'Alice returns from the game menu after a repeat draw offer is %s',
  async (answer) => {
    const menu = drawOfferMenu(answer);
    await operateGameSessionControls(menu.s, 'alice', { operation: 'offer' });
    expect(menu.place()).toBe('stage');
    expect(menu.taps).toEqual(
      answer === 'accepted'
        ? ['game-session-offer']
        : ['game-session-offer', 'game-session-resume']
    );
  }
);
