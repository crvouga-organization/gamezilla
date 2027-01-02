import { expect } from 'bun:test';
import { JOURNEY_WAIT_MS } from '@product/app-shell-harness/journey-gestures';
import {
  expectMultiplayerLoss,
  expectMultiplayerWin,
  expectSharedMultiplayerGame,
  openWithE4AndE5,
  PLAY_E4,
  PLAY_E5,
  resignMultiplayerJourney,
  startMultiplayerSearch,
} from '@product/app-shell-harness/multiplayer-journey';
import {
  gameCommand,
  ownerOf,
  sameBoards,
} from '@product/game-matchmaking-harness/matched-game-world';
import { setMultiplayerConnection } from '@product/game-matchmaking-harness/multiplayer-connection';
import {
  reviewMultiplayerMoves,
  shownEarlierPosition,
} from '@product/game-matchmaking-harness/multiplayer-review';
import {
  closeSpaceScreen,
  returnToOwnSpace,
  stopSpace,
} from '@product/spaces-harness/space-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { Chess } from 'chess.js';
import { withBoardMoves } from './game-session-move-list';
import { existing } from './journey-account';
import type { Device } from './journey-app';
import { chess, device, newSpace } from './journey-app';
import { find, multiplayer } from './journey-play';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';

const other = 'guest';
async function pair(w: AppWorld) {
  await w.journey.openPeer('signed-in');
  await w.journey.actAsGuest(
    'look for a five minute opponent',
    startMultiplayerSearch('5+0')
  );
  await expectSharedMultiplayerGame(w.journey, JOURNEY_WAIT_MS);
  return sameBoards(w, 'alice', other, (g) => g.outcome === 'ongoing');
}
async function game(w: AppWorld) {
  const { d, steps } = await existing(w);
  let initial = '';
  const begin: Transition[] = [
    ...steps,
    ...newSpace(d),
    chess(d),
    multiplayer(d),
    via(
      'Finds an opponent with an account online',
      'Multiplayer: Finding an opponent',
      async () => {
        await find(d);
      }
    ),
    via('MatchFormed', 'Multiplayer: Playing multiplayer', async () => {
      initial = (await pair(w)).id;
      expect(initial).toBeTruthy();
    }),
  ];
  return { d, begin, initial: () => initial };
}
function playAndOfferAnother(d: Device): Transition[] {
  const w = d.w;
  return [
    via(
      'Plays a legal multiplayer move on their turn',
      'Multiplayer: Playing multiplayer',
      async () => {
        await openWithE4AndE5(w.journey);
      }
    ),
    via('A multiplayer player resigns', 'Multiplayer: Won result', async () => {
      await w.journey.actAsGuest('resign', resignMultiplayerJourney);
      await expectMultiplayerWin(d.ui);
      await w.journey.actAsGuest('see defeat', expectMultiplayerLoss);
    }),
    via(
      'Offers a permitted multiplayer rematch',
      'Multiplayer: Rematch offered',
      async () => {
        await d.hit('multiplayer-offer-rematch');
        await d.see('multiplayer-rematch-offered');
      }
    ),
  ];
}

export async function rematch(w: AppWorld): Promise<Path> {
  const { d, begin, initial } = await game(w);
  return {
    steps: [
      ...begin,
      ...playAndOfferAnother(d),
      via(
        'The other participant accepts the multiplayer rematch',
        'Multiplayer: Playing multiplayer',
        async () => {
          const peer = await device(w, other);
          await peer.hit('multiplayer-accept-rematch');
          await sameBoards(
            w,
            d.id,
            other,
            (g) =>
              g.id !== initial() && g.outcome === 'ongoing' && g.revision === 0
          );
          await expectSharedMultiplayerGame(w.journey, JOURNEY_WAIT_MS);
        }
      ),
      via(
        'Plays a legal multiplayer move on their turn',
        'Multiplayer: Playing multiplayer',
        async () => {
          await openWithE4AndE5(w.journey);
        }
      ),
    ],
    ends: {
      'Multiplayer: Playing multiplayer': async () => {
        const second = await sameBoards(
          w,
          d.id,
          other,
          (g) => g.revision === 2 && g.outcome === 'ongoing'
        );
        expect(second.id).not.toBe(initial());
      },
    },
  };
}
async function expectReturnedWin(d: Device, id: string, fen: string) {
  await expectMultiplayerWin(d.ui);
  const g = await sameBoards(d.w, d.id, other);
  expect(g.id).toBe(id);
  expect(g.revision).toBe(3);
  expect(g.reason).toBe('resignation');
  expect(g.outcome).toBe(
    g.white_id === (await ownerOf(d.w, d.id)) ? 'white' : 'black'
  );
  expect(g.fen).toBe(fen);
  expect(
    await d.ui.get('multiplayer-game').attribute('data-shown-position')
  ).toBe(g.fen);
  const replay = new Chess();
  replay.loadPgn(g.pgn);
  expect(replay.history()).toEqual(['e4', 'e5']);
  expect(replay.fen()).toBe(g.fen);
  expect(replay.getHeaders()['Result']).toBe(
    g.outcome === 'white' ? '1-0' : '0-1'
  );
}

export async function offline(w: AppWorld): Promise<Path> {
  const { d, begin, initial } = await game(w);
  const board = d.ui.get('multiplayer-game');
  const opening = new Chess();
  opening.move('e4');
  const afterE4 = opening.fen();
  opening.move('e5');
  const afterE5 = opening.fen();
  return {
    steps: [
      ...begin,
      via(
        'A multiplayer participant loses connection',
        'Multiplayer: Offline multiplayer',
        async () => {
          await openWithE4AndE5(w.journey);
          expect(await board.attribute('data-revision')).toBe('2');
          expect(await board.attribute('data-shown-position')).toBe(afterE5);
          await w.s.apply(setMultiplayerConnection, d.id, false);
          await d.see('multiplayer-offline');
        }
      ),
      via(
        'Connection returns to a finished multiplayer game',
        'Multiplayer: Finished multiplayer',
        async () => {
          await w.journey.actAsGuest('resign', resignMultiplayerJourney);
          await w.journey.actAsGuest('see defeat', expectMultiplayerLoss);
          await w.s.apply(setMultiplayerConnection, d.id, true);
          await d.hidden('multiplayer-offline');
          await expectMultiplayerWin(d.ui);
        }
      ),
      via(
        'Reviews the multiplayer moves',
        'Multiplayer: Reviewing multiplayer',
        async () => {
          await w.s.apply(reviewMultiplayerMoves, d.id, 1);
          expect(await shownEarlierPosition(d.s, d.id)).toBe(1);
          expect(await board.attribute('data-shown-position')).toBe(afterE4);
        }
      ),
      via(
        'Returns to the multiplayer result',
        'Multiplayer: Finished multiplayer',
        async () => {
          await w.s.apply(reviewMultiplayerMoves, d.id, 'current');
          await d.hidden('multiplayer-reviewing');
          if (await d.ui.get('multiplayer-moves-close').isVisible())
            await d.hit('multiplayer-moves-close');
        }
      ),
    ],
    ends: {
      'Multiplayer: Finished multiplayer': () =>
        expectReturnedWin(d, initial(), afterE5),
    },
  };
}
async function waiting(w: AppWorld) {
  const d = await device(w);
  await w.s.apply(signInWithGoogle, d.id);
  for (const t of [...newSpace(d), chess(d), multiplayer(d)]) await t[2]();
  await find(d);
  const first = await pair(w);
  const white = first.white_id === (await ownerOf(w, d.id)) ? d.id : other;
  const black = white === d.id ? other : d.id;
  expect((await gameCommand(w, white, 'offerMultiplayerDraw')).result.ok).toBe(
    true
  );
  const offered = (revision = 0) =>
    sameBoards(
      w,
      d.id,
      other,
      (g) =>
        g.revision === revision &&
        g.id === first.id &&
        g.draw_offer_by === first.white_id
    );
  await offered();
  await w.s.apply(stopSpace, d.id);
  await d.hit(H.spaceStoppedBack);
  for (const step of newSpace(d)) await step[2]();
  await w.s.apply(closeSpaceScreen, d.id);
  const steps: Transition[] = [
    via('SignedIn', 'Identity: Account signed in', async () => {
      expect(await signedInAccountOf(d.s, d.id)).toBeTruthy();
    }),
    via(
      'Returns to a hosted open space',
      'Spaces: Hosting a space',
      async () => {
        await w.s.apply(returnToOwnSpace, d.id);
        await d.see(H.spaceClose);
      }
    ),
    via('Opens modes in space', 'Spaces: Modes', async () => {
      await d.hit(H.spaceMode('multiplayer'));
      await d.see('multiplayer-game');
    }),
    via('Opens multiplayer chess', 'App: Multiplayer', async () => {
      await d.see('multiplayer-game');
    }),
    via(
      'Returns to a multiplayer game with a waiting draw offer',
      'Multiplayer: Draw offered',
      async () => {
        await offered();
        await (await device(w, black)).see('multiplayer-accept-draw');
      }
    ),
  ];
  return { steps, white, black, offered, id: first.id };
}
export async function playOn(w: AppWorld): Promise<Path> {
  const { steps, white, black, offered, id } = await waiting(w);
  return {
    steps: [
      ...steps,
      via(
        'The offering participant plays a legal multiplayer move',
        'Multiplayer: Draw offered',
        async () => {
          await PLAY_E4((await device(w, white)).ui);
          expect((await offered(1)).revision).toBe(1);
        }
      ),
      via(
        'The offered participant plays a legal multiplayer move',
        'Multiplayer: Playing multiplayer',
        async () => {
          await PLAY_E5((await device(w, black)).ui);
          const whiteDevice = await device(w, white);
          await withBoardMoves(whiteDevice.ui, () =>
            whiteDevice.text('multiplayer-move-2', 'e5')
          );
        }
      ),
    ],
    ends: {
      'Multiplayer: Playing multiplayer': async () => {
        const game = await sameBoards(w, white, black, (g) => g.revision === 2);
        expect(game.id).toBe(id);
        expect(game.draw_offer_by ?? '').toBe('');
        expect(game.outcome).toBe('ongoing');
      },
    },
  };
}
export async function offerBack(w: AppWorld): Promise<Path> {
  const { steps, white, black, id } = await waiting(w);
  return {
    steps: [
      ...steps,
      via(
        'Offers the multiplayer draw back',
        'Multiplayer: Drawn result',
        async () => {
          expect(
            (await gameCommand(w, black, 'offerMultiplayerDraw')).result.ok
          ).toBe(true);
        }
      ),
    ],
    ends: {
      'Multiplayer: Drawn result': async () => {
        const game = await sameBoards(
          w,
          white,
          black,
          (g) => g.outcome === 'draw'
        );
        expect(game.id).toBe(id);
        expect(game.reason).toBe('agreement');
      },
    },
  };
}
