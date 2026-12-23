import { expect } from 'bun:test';
import type { AppWorld, Path } from '@libs/runtime-harness-ts/journey-route';
import { type Transition, via } from '@libs/runtime-harness-ts/journey-route';
import { chooseMultiplayerTimeControl } from '@libs/runtime-harness-ts/multiplayer-time-control-gesture';

import '@pkgs/chess-board-root-client-ts/testing/styles';
import {
  ownerOf,
  sameBoards,
} from '@libs/game-matchmaking-harness-ts/matched-game-world';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { chess, device, newSpace } from '@libs/runtime-harness-ts/journey-app';
import { JOURNEY_WAIT_MS } from '@libs/runtime-harness-ts/journey-gestures';
import { find, multiplayer } from '@libs/runtime-harness-ts/journey-play';
import {
  expectNoMultiplayerGame,
  expectSharedMultiplayerGame,
  openMultiplayerJourney,
  tapFindOpponent,
} from '@libs/runtime-harness-ts/multiplayer-journey';
import {
  beginPersonalArrow,
  finishPersonalArrow,
} from '@pkgs/chess-board-root-harness-ts/annotation-actions';
import { readAnnotations } from '@pkgs/chess-board-root-harness-ts/annotation-reads';
import {
  beginDrag,
  boardSystem,
  finishAnimation,
  readBoard,
  selectSquare,
  setupBoard,
} from '@pkgs/chess-board-root-harness-ts/chess-board';
import {
  choosePromotion,
  dropHeldPiece,
} from '@pkgs/chess-board-root-harness-ts/interaction-actions';
import { WHITE_PROMOTION } from '@pkgs/chess-board-root-harness-ts/interaction-fixtures';
import {
  readActivityMoves,
  readInteraction,
  readPiece,
  readPromotionChoices,
} from '@pkgs/chess-board-root-harness-ts/interaction-reads';
import { readCurrent } from '@pkgs/matchmaking-sql-shared-ts/search-read';
import { independent } from './model-examples';
import { openTools } from './model-tools';

async function promotionBoard(w: AppWorld) {
  const r = await independent(w, boardSystem.run({ seed: 424242 }));
  const knight = async () => {
    expect(await r.read(readPiece, 'a8')).toEqual({
      side: 'White',
      piece: 'knight',
    });
    expect(await r.read(readPiece, 'a7')).toBeNull();
    expect(await r.read(readActivityMoves)).toMatchObject([
      { from: 'a7', to: 'a8', promotion: 'knight' },
    ]);
    expect((await r.read(readBoard)).active).toBe(0);
  };
  const clear = async () => {
    expect(await r.read(readAnnotations)).toMatchObject({
      personalArrows: [],
      unfinished: [],
      circles: [],
    });
    await knight();
  };
  return { r, knight, clear };
}

function illegalKnightDrop({
  r,
}: Awaited<ReturnType<typeof promotionBoard>>): Transition[] {
  return [
    via(
      'Opens the chessboard example',
      'Tools: Chessboard example',
      async () => {
        await r.apply(setupBoard, {
          fen: WHITE_PROMOTION,
          enableUserArrows: true,
        });
        expect(await r.read(readPiece, 'a7')).toMatchObject({
          piece: 'pawn',
        });
      }
    ),
    via('Holds a movable chess piece', 'Chess Board: Held piece', async () => {
      await r.apply(beginDrag, 'a7');
      expect((await r.read(readBoard)).holding).toBe(true);
    }),
    via(
      'Drops on an illegal destination',
      'Chess Board: Settled board',
      async () => {
        await r.apply(dropHeldPiece, 'c6');
        expect((await r.read(readBoard)).holding).toBe(false);
        expect(await r.read(readActivityMoves)).toEqual([]);
        expect(await r.read(readPiece, 'a7')).toMatchObject({
          piece: 'pawn',
        });
      }
    ),
  ];
}

function promotePawn({
  r,
  knight,
}: Awaited<ReturnType<typeof promotionBoard>>): Transition[] {
  return [
    via(
      'Selects a movable chess piece',
      'Chess Board: Selected piece',
      async () => {
        await r.apply(selectSquare, 'a7');
        expect((await r.read(readInteraction)).selected).toBe('a7');
      }
    ),
    via(
      'Moves a pawn to promotion',
      'Chess Board: Promotion piece',
      async () => {
        await r.apply(selectSquare, 'a8');
        expect(await r.read(readPromotionChoices)).toEqual([
          'queen',
          'rook',
          'bishop',
          'knight',
        ]);
        expect(await r.read(readActivityMoves)).toEqual([]);
      }
    ),
    via('Chooses Knight', 'Chess Board: Moving pieces', async () => {
      await r.apply(choosePromotion, 'knight');
      expect((await r.read(readBoard)).active).toBeGreaterThan(0);
    }),
    via(
      'The board settles after the move',
      'Chess Board: Settled board',
      async () => {
        await r.apply(finishAnimation);
        await knight();
      }
    ),
  ];
}

export async function board(w: AppWorld): Promise<Path> {
  const ctx = await promotionBoard(w);
  const { r, clear } = ctx;
  return {
    steps: [
      openTools(w),
      ...illegalKnightDrop(ctx),
      ...promotePawn(ctx),
      via('Draws a board arrow', 'Chess Board: Drawing a mark', async () => {
        await r.apply(beginPersonalArrow, 'e2', 'e4');
        expect((await r.read(readAnnotations)).unfinished).toHaveLength(1);
      }),
      via(
        'Finishes a personal board mark',
        'Chess Board: Personal marks',
        async () => {
          await r.apply(finishPersonalArrow);
          const arrows = (await r.read(readAnnotations)).personalArrows;
          expect(arrows).toHaveLength(1);
          expect(arrows[0]).toContain('e2-e4');
        }
      ),
      via(
        'Clears personal board marks',
        'Chess Board: Settled board',
        async () => {
          await r.apply(selectSquare, 'd5');
          await clear();
        }
      ),
    ],
    ends: { 'Chess Board: Settled board': clear },
  };
}

async function pairingSearch(w: AppWorld) {
  const d = await device(w);
  const search = async (id: string) =>
    readCurrent(
      d.s.harness.serverSql.sqlClient,
      await ownerOf(w, id),
      d.s.harness.clock.now()
    );
  const state = { wait: '', game: '' };

  const verify = async () => {
    const paired = await sameBoards(
      w,
      d.id,
      'guest',
      (g) => g.id === state.game && g.revision === 0 && g.outcome === 'ongoing'
    );
    expect([paired.white_id, paired.black_id].sort()).toEqual(
      [await ownerOf(w, d.id), await ownerOf(w, 'guest')].sort()
    );
    expect((await search(d.id))?.participantId).toBe(state.wait);
    for (const id of [d.id, 'guest'])
      expect((await search(id))?.result).toMatchObject({
        status: 'matched',
        matchId: state.game,
      });
  };
  return { w, d, search, state, verify };
}

function searchWithoutOpponent({
  d,
  w,
  search,
  state,
}: Awaited<ReturnType<typeof pairingSearch>>): Transition[] {
  return [
    via(
      'Opens the matchmaking example',
      'Tools: Matchmaking example',
      async () => {
        await w.s.apply(signInWithGoogle, d.id);
        for (const t of [...newSpace(d), chess(d), multiplayer(d)])
          await t[2]();
      }
    ),
    via(
      'Starts an allowed matchmaking wait',
      'Matchmaking: Waiting',
      async () => {
        await find(d);
        await w.s.until(
          async () => (await search(d.id))?.result?.status === 'waiting',
          { maxMs: JOURNEY_WAIT_MS }
        );
        const initial = await search(d.id);
        expect(initial?.result?.status).toBe('waiting');
        state.wait = initial?.participantId ?? '';
        expect(state.wait).toBeTruthy();
        await d.text('multiplayer-waiting-range', '±50');
      }
    ),
    via(
      'Changes a valid matchmaking range',
      'Matchmaking: Waiting',
      async () => {
        await w.s.advanceTime(1000);
        await d.text('multiplayer-waiting-range', '±60');
      }
    ),
    via(
      'Only an incomplete group is available',
      'Matchmaking: Waiting',
      async () => {
        expect(await search(d.id)).toMatchObject({
          participantId: state.wait,
          result: { status: 'waiting' },
        });
        await expectNoMultiplayerGame(d.ui);
      }
    ),
  ];
}

function formPair({
  d,
  w,
  search,
  state,
}: Awaited<ReturnType<typeof pairingSearch>>): Transition[] {
  return [
    via('MatchFormed', 'Matchmaking: Complete match', async () => {
      await w.journey.openPeer('signed-in');
      await w.journey.actAsGuest(
        'open the opponent choices',
        openMultiplayerJourney
      );
      await w.s.advanceTime(1000);
      await w.journey.actAsGuest('join the five-minute game', async (ui) => {
        await chooseMultiplayerTimeControl(ui, '5+0');
        await tapFindOpponent(ui);
      });
      await w.s.until(
        async () => (await search(d.id))?.result?.status === 'matched',
        { maxMs: JOURNEY_WAIT_MS }
      );
      const result = (await search(d.id))?.result;
      if (result?.status !== 'matched') throw new Error('No lasting match');
      state.game = result.matchId;
      expect(result.peers).toHaveLength(1);
      expect(result.peers[0]?.participantId).toBe(
        (await search('guest'))?.participantId
      );
    }),
    via(
      'Opens the matched chess game',
      'Multiplayer: Playing multiplayer',
      async () => {
        await expectSharedMultiplayerGame(w.journey, JOURNEY_WAIT_MS);
      }
    ),
  ];
}

export async function match(w: AppWorld): Promise<Path> {
  const ctx = await pairingSearch(w);
  const { verify } = ctx;
  return {
    steps: [openTools(w), ...searchWithoutOpponent(ctx), ...formPair(ctx)],
    ends: { 'Multiplayer: Playing multiplayer': verify },
  };
}
