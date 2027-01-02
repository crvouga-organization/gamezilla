import { expect } from 'bun:test';
import {
  acceptBlack,
  becomeReady,
  expectBlackNamed,
  expectBoardFacing,
  expectGameSessionBotReply,
  expectGameSessionResigned,
  expectInvitationToBlack,
  expectStartable,
  playGameSessionE4,
  readOwnBlackName,
  readWhiteName,
  resignGameSession,
  startReadyGame,
} from '@product/app-shell-harness/game-session-journey';
import { joinFromLink } from '@product/app-shell-harness/space-gestures';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import { GAME_SESSION_MATERIAL } from '@product/chess-root-harness/game-session-histories';
import { readGameSessionTime } from '@product/game-session-harness/game-session-clocks';
import { playHistory } from '@product/game-session-harness/game-session-lineup';
import { gameSessionView } from '@product/game-session-harness/game-session-probe';
import {
  attemptGameSession,
  configureGameSessionChoice,
} from '@product/game-session-harness/game-session-ui';
import {
  registeredHarnessGames,
  registerHarnessGames,
} from '@product/game-session-harness/harness-game-of';
import { gameSessionTimeLeft } from '@product/game-session-shared/game-session-times';
import {
  closeSpaceScreen,
  returnToOwnSpace,
} from '@product/spaces-harness/space-actions';
import { Handles as H } from '@product/test-ids-shared/handles';
import { partition } from '@product/test-world-harness/actions';
import { chess, type Device, device, newSpace } from './journey-app';
import { tap } from './journey-gestures';
import type { AppWorld, Path, Transition } from './journey-route';
import { via } from './journey-route';
import { selectSpaceGameInMode } from './space-mode-gestures';

const peer = 'guest';
async function game(d: Device) {
  const current = (await gameSessionView(d.s, d.id)).current;
  if (!current) throw new Error('No Game Session on ' + d.id);
  return current;
}
async function create(w: AppWorld) {
  const d = await device(w);
  const games = registeredHarnessGames(d.s);
  if (!games.some((g) => g.shared.id === 'chess'))
    registerHarnessGames(d.s.harness.composition, [
      ...games,
      CHESS_HARNESS_GAME,
    ]);
  return d;
}
function open(d: Device, mode = 'vs-human'): Transition {
  return [
    'Opens a Game Session',
    ['App: Game session'],
    async () => {
      await d.hit(H.spaceMode(mode));
      await selectSpaceGameInMode(d.ui, 'chess');
      await d.see('game-session-content');
    },
  ];
}
function setup(d: Device): Transition {
  return [
    'The host creates a Game Session',
    ['Game Session: Configuring'],
    async () => {
      await d.hit('game-session-create');
      await d.hidden('game-session-create');
      expect((await game(d)).status).toBe('configuring');
    },
  ];
}
async function playing(d: Device) {
  const g = await game(d);
  expect(g.status).toBe('active');
  expect(g.turn).toBe('white');
  return g.id;
}
function startBoard(d: Device): Transition {
  return [
    'The creator starts the agreed game',
    ['Game Session: Playing'],
    async () => {
      await startReadyGame(d.ui);
      await playing(d);
    },
  ];
}
function prepareBotGame(d: Device): Transition[] {
  const w = d.w;
  return [
    via(
      'Assigns a permitted person or bot to a side',
      'Game Session: Configuring',
      async () => {
        expect((await game(d)).black.kind).toBe('bot');
        if ((await game(d)).ready.includes('white'))
          await w.s.apply(configureGameSessionChoice, d.id, {
            operation: 'unready',
          });
        expect((await game(d)).ready).not.toContain('white');
      }
    ),
    via(
      'A participant confirms readiness',
      'Game Session: Partly ready',
      async () => {
        await w.s.apply(configureGameSessionChoice, d.id, {
          operation: 'ready',
        });
        expect((await game(d)).ready).toContain('white');
      }
    ),
    via(
      'Both sides are filled and every person is ready for the current choices',
      'Game Session: Ready to start',
      async () => {
        await expectStartable(d.ui);
        expect((await game(d)).white.kind).toBe('person');
      }
    ),
  ];
}

function createBotSession(w: AppWorld, d: Device) {
  return via(
    'The host creates a Game Session',
    'Game Session: Configuring',
    async () => {
      await w.s.apply(configureGameSessionChoice, d.id, {
        operation: 'create',
        mode: 'vs-bot',
      });
    }
  );
}

export async function bot(w: AppWorld): Promise<Path> {
  const d = await create(w);
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      open(d, 'vs-bot'),
      createBotSession(w, d),
      ...prepareBotGame(d),
      startBoard(d),
      via(
        'Plays a legal Game Session move on their turn',
        'Game Session: Playing',
        async () => {
          await playGameSessionE4(d.ui);
          await expectGameSessionBotReply(d.ui);
        }
      ),
      via(
        'A participant resigns the Game Session',
        'Game Session: Finished',
        async () => {
          await resignGameSession(d.ui);
          await expectGameSessionResigned(d.ui);
        }
      ),
      via(
        'Reviews the Game Session’s moves',
        'Game Session: Reviewing',
        async () => {
          if (await d.ui.get('game-result-close').isVisible())
            await d.hit('game-result-close');
          await d.hit('board-moves');
          await d.hit('game-session-review-move-1');
          await d.see('game-session-back-to-live');
        }
      ),
      via(
        'Returns to the Game Session result',
        'Game Session: Finished',
        async () => {
          await d.hit('game-session-back-to-live');
          await d.hidden('game-session-back-to-live');
        }
      ),
    ],
    ends: {
      'Identity: Guest': d.guest,
      'Game Session: Finished': async () => {
        await expectGameSessionResigned(d.ui);
        expect((await game(d)).status).toBe('completed');
      },
    },
  };
}
async function join(d: Device) {
  await d.w.journey.openGuest(await d.w.journey.spaceLink());
  await d.w.journey.actAsGuest('join the host', joinFromLink);
  return device(d.w, peer);
}
function invitation(d: Device): Transition[] {
  return [
    via(
      'Invites a permitted person to an open side',
      'Game Session: Invitation pending',
      async () => {
        const guest = await join(d);
        const host = await readWhiteName(d.ui);
        await d.hit('game-session-black-choices');
        await d.hit('game-session-black-invitable');
        await d.see('game-session-black-invited');
        await expectInvitationToBlack(host)(guest.ui);
      }
    ),
    via(
      'The invited person accepts a current invitation',
      'Game Session: Configuring',
      async () => {
        const guest = await device(d.w, peer);
        await acceptBlack(guest.ui);
        await expectBlackNamed(await readOwnBlackName(guest.ui))(d.ui);
      }
    ),
  ];
}
function ready(d: Device): Transition[] {
  return [
    via(
      'A participant confirms readiness',
      'Game Session: Partly ready',
      async () => {
        if ((await game(d)).ready.includes('black'))
          await tap((await device(d.w, peer)).ui, 'game-session-ready');
        await d.w.s.until((s) => gameSessionView(s, d.id), {
          pred: (view) => view.current?.ready.includes('black') === false,
          maxMs: 10000,
        });
        await becomeReady(d.ui);
        expect((await game(d)).ready).toEqual(['white']);
      }
    ),
    via(
      'Both sides are filled and every person is ready for the current choices',
      'Game Session: Ready to start',
      async () => {
        await becomeReady((await device(d.w, peer)).ui);
        await expectStartable(d.ui);
        expect([...(await game(d)).ready].sort()).toEqual(['black', 'white']);
      }
    ),
    startBoard(d),
  ];
}
export async function invite(w: AppWorld): Promise<Path> {
  const d = await create(w);
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      open(d),
      setup(d),
      ...invitation(d),
      ...ready(d),
    ],
    ends: {
      'Game Session: Playing': async () => {
        const guest = await device(w, peer);
        await expectBoardFacing('white')(d.ui);
        await expectBoardFacing('black')(guest.ui);
        expect(await playing(d)).toBe(await playing(guest));
      },
    },
  };
}
async function leave(d: Device) {
  const black = (await gameSessionView(d.s, peer)).myId;
  await d.w.s.apply(partition, peer);
  const probe = await d.w.s.until((s) => gameSessionView(s, d.id), {
    pred: (v) => v.away[black] !== undefined,
    maxMs: 10000,
  });
  const since = probe.away[black];
  if (since === undefined) throw new Error('No away time for Black');
  return since;
}
async function claim(d: Device, since: number, at: number) {
  const elapsed = (await d.w.s.read(readGameSessionTime)) - since;
  expect(elapsed).toBeLessThanOrEqual(at);
  await d.w.s.advanceTime(at - elapsed);
  await d.w.s.apply(attemptGameSession, d.id, { operation: 'claimWin' });
}
export async function away(w: AppWorld): Promise<Path> {
  const d = await create(w);
  let since = 0;
  return {
    steps: [
      ...newSpace(d),
      chess(d),
      open(d),
      setup(d),
      via(
        'Assigns a permitted person or bot to a side',
        'Game Session: Configuring',
        async () => {
          for (const t of invitation(d)) await t[2]();
          expect((await game(d)).black.kind).toBe('person');
        }
      ),
      ...ready(d),
      via(
        'Claims a win after the opponent was away for only fifty-nine seconds',
        'Game Session: Away claim refused',
        async () => {
          since = await leave(d);
          await claim(d, since, 59000);
          expect((await gameSessionView(d.s, d.id)).error).toBe(
            'may still return'
          );
        }
      ),
      via(
        'Returns to the Game Session board',
        'Game Session: Playing',
        async () => {
          await d.see('game-session-board');
          await playing(d);
        }
      ),
      via(
        'Claims a win after the opponent was away for sixty seconds',
        'Game Session: Finished',
        async () => {
          await claim(d, since, 60000);
          expect((await game(d)).status).toBe('completed');
        }
      ),
    ],
    ends: {
      'Game Session: Finished': async () => {
        expect((await game(d)).outcome).toBe(
          'white wins because black stayed away'
        );
      },
    },
  };
}
async function pending(d: Device) {
  const by = (await gameSessionView(d.s, d.id)).myId;
  expect(by).toBeTruthy();
  await d.w.s.until((s) => gameSessionView(s, peer), {
    pred: (p) => p.current?.drawOfferedBy === by,
    maxMs: 10000,
  });
}
function offer(d: Device): Transition {
  return [
    'Offers a Game Session draw',
    ['Game Session: Draw offered'],
    async () => {
      await d.w.s.apply(configureGameSessionChoice, d.id, {
        operation: 'offer',
      });
      await pending(d);
    },
  ];
}
async function returnToBoard(d: Device, timed: boolean) {
  const { w } = d;
  for (const t of [setup(d), ...invitation(d)]) await t[2]();
  if (timed)
    await w.s.apply(configureGameSessionChoice, d.id, {
      operation: 'clock',
      minutes: 1,
      increment: 0,
    });
  for (const t of ready(d)) await t[2]();
  if (timed)
    await playHistory(d.s, {
      label: 'Chess',
      host: d.id,
      people: [d.id, peer],
      seats: { white: d.id, black: peer },
      moves: GAME_SESSION_MATERIAL.slice(0, 52),
    });
  const id = await playing(d);
  await w.s.apply(closeSpaceScreen, d.id);
  await w.s.apply(returnToOwnSpace, d.id);
  await d.see('game-session-board');
  expect(await playing(d)).toBe(id);
}
async function resume(w: AppWorld, timed: boolean) {
  const d = await create(w);
  for (const t of newSpace(d)) await t[2]();
  await w.s.apply(closeSpaceScreen, d.id);
  const steps: Transition[] = [
    via(
      'Returns to a hosted open space',
      'Spaces: Hosting a space',
      async () => {
        await w.s.apply(returnToOwnSpace, d.id);
        await d.see(H.spaceClose);
      }
    ),
    chess(d),
    open(d),
    via(
      'Returns to an active Game Session',
      'Game Session: Playing',
      async () => {
        await returnToBoard(d, timed);
      }
    ),
    offer(d),
  ];
  return { d, steps };
}
export async function draw(w: AppWorld): Promise<Path> {
  const { d, steps } = await resume(w, false);
  return {
    steps: [
      ...steps,
      via(
        'The other participant declines the Game Session draw',
        'Game Session: Waiting to offer again',
        async () => {
          await w.s.apply(configureGameSessionChoice, peer, {
            operation: 'reject',
          });
          await w.s.until((s) => gameSessionView(s, d.id), {
            pred: (p) => p.current?.drawOfferedBy === '',
          });
        }
      ),
      via(
        'Offers the declined Game Session draw again before moving',
        'Game Session: Waiting to offer again',
        async () => {
          await w.s.apply(attemptGameSession, d.id, { operation: 'offer' });
          expect((await gameSessionView(d.s, d.id)).error).toBe(
            'offer again after moving'
          );
          expect((await game(d)).drawOfferedBy).toBe('');
        }
      ),
      via(
        'The offering participant plays their next legal Game Session move',
        'Game Session: Playing',
        async () => {
          await playGameSessionE4(d.ui);
          expect((await game(d)).turn).toBe('black');
        }
      ),
      offer(d),
    ],
    ends: { 'Game Session: Draw offered': () => pending(d) },
  };
}
export async function clock(w: AppWorld): Promise<Path> {
  const { d, steps } = await resume(w, true);
  return {
    steps: [
      ...steps,
      via(
        'A Game Session clock expires against a side unable to mate',
        'Game Session: Drawn result',
        async () => {
          const g = await game(d);
          expect(g.moves).toHaveLength(52);
          expect(g.fen.split(' ')[0]?.replace(/[^a-z]/g, '')).toBe('k');
          const remaining = gameSessionTimeLeft(
            g,
            'white',
            await w.s.read(readGameSessionTime)
          );
          expect(remaining).toBeGreaterThan(0);
          await w.s.advanceTime(remaining);
          await w.s.until((s) => gameSessionView(s, d.id), {
            pred: (p) => p.current?.status === 'completed',
          });
        }
      ),
    ],
    ends: {
      'Game Session: Drawn result': async () => {
        expect((await game(d)).outcome).toBe('draw');
        expect((await game(await device(w, peer))).outcome).toBe('draw');
      },
    },
  };
}
