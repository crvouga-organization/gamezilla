import { expect } from 'bun:test';
import { type Device, device } from '@product/app-shell-harness/journey-app';
import type {
  AppWorld,
  Path,
  Transition,
} from '@product/app-shell-harness/journey-route';
import { via } from '@product/app-shell-harness/journey-route';
import { CHESS_HARNESS_GAME } from '@product/chess-root-harness/chess-harness-game';
import {
  failCatalogueLoad,
  finishCatalogueLoad,
  joinPuzzleTeam,
} from '@product/game-session-harness/catalogue-load';
import {
  registeredHarnessGames,
  registerHarnessGames,
} from '@product/game-session-harness/harness-game-of';
import {
  followPuzzleImport,
  readPuzzleImport,
  startPuzzleLoading,
  untilPuzzleImport,
} from '@product/game-session-harness/puzzle-import-ui';
import { openLoaderPlace } from '@product/game-session-harness/puzzle-loader-places';
import {
  savePuzzleFile,
  surveyPuzzleSource,
} from '@product/game-session-harness/puzzle-source-ui';
import {
  onlineNowRow,
  watchedPlace,
  watchedScreen,
} from '@product/observatory-actions-harness/session-reads';
import {
  openPersonApp,
  openUserObservatory,
  watchLive,
} from '@product/observatory-actions-harness/user-observatory-actions';
import { ADMINISTRATION_PATH } from '@product/observatory-shared/observatory-routes';
import { Handles as H } from '@product/test-ids-shared/handles';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import {
  openAccount,
  openSettings,
} from '@product/test-world-harness/shell-actions';

async function site(d: Device) {
  const actor = d.s.actors.get(d.id);
  if (!actor) throw new Error('Administrator has no app');
  await actor.openLink(ADMINISTRATION_PATH);
  await d.s.session.waitForIdle();
  expect(await actor.currentPath()).toContain(ADMINISTRATION_PATH);
}
export async function dashboard(d: Device) {
  await site(d);
  await d.w.s.until(() => d.ui.snapshotHtml(), {
    maxMs: 15000,
    pred: (html) =>
      html?.includes('Puzzle catalogues') === true &&
      html.includes('User Observatory'),
  });
}
function admin(d: Device): Transition[] {
  return [
    via('Opens the administration site', 'Administration', async () => {
      await site(d);
    }),
    via(
      'Signs in with an administrator account',
      'Administration: Dashboard',
      async () => {
        await d.w.s.apply(signInWithGoogle, d.id);
        expect(await d.w.s.read(signedInAccountOf, d.id)).toBeTruthy();
        await d.w.s.apply(joinPuzzleTeam, d.id);
        await dashboard(d);
      }
    ),
  ];
}
async function observatoryControls(w: AppWorld, id: string) {
  const d = await device(w, id);
  const open = async () => {
    await w.s.apply(openUserObservatory, id);
    await w.s.until((s) => onlineNowRow(s, id, 'bob'), {
      pred: (v) => v !== null,
      maxMs: 15000,
    });
  };
  const status = { watched: false };
  return { d, w, id, open, status };
}

function followVisitor({
  open,
  w,
  id,
  d,
  status,
}: Awaited<ReturnType<typeof observatoryControls>>): Transition[] {
  return [
    via('Opens the User Observatory', 'Tools: User Observatory', async () => {
      await w.s.apply(openPersonApp, 'bob');
      await open();
    }),
    via('Watches someone live', 'Observatory: Watching live', async () => {
      await w.s.apply(watchLive, id, 'bob');
      await w.s.until((s) => watchedPlace(s, id), {
        pred: Boolean,
        maxMs: 10000,
      });
      expect(await w.s.read(watchedScreen, id)).toBeNull();
    }),
    via(
      'The watched person moves around the app',
      'Observatory: Watching live',
      async () => {
        await w.s.apply(openAccount, 'bob');
        await w.s.until((s) => watchedPlace(s, id), {
          pred: (place) => place === 'Sign-in methods',
          maxMs: 10000,
        });
        expect(await w.s.read(watchedScreen, id)).toBeNull();
        status.watched = true;
      }
    ),
    via(
      'Returns to the User Observatory',
      'Observatory: User Observatory',
      async () => {
        await open();
        await d.hidden('live-watch-screen');
      }
    ),
  ];
}

export async function observatory(w: AppWorld, id = 'alice'): Promise<Path> {
  const ctx = await observatoryControls(w, id);
  return {
    steps: [...admin(ctx.d), ...followVisitor(ctx)],
    ends: {
      'Observatory: User Observatory': async () => {
        expect(ctx.status.watched).toBe(true);
      },
    },
  };
}

async function puzzleImportControls(w: AppWorld, id: string) {
  const d = await device(w, id);
  const read = () => w.s.read(readPuzzleImport, id);
  const wait = (status: string) =>
    untilPuzzleImport(w.s, id, {
      maxMs: 15000,
      pred: (v) => v.status === status,
    });
  const begin = async () => {
    await w.s.apply(startPuzzleLoading, id);
    await wait('adding');
  };
  return { d, w, id, begin, read, wait };
}

function preparePuzzleFile({
  w,
  d,
  id,
  read,
  wait,
}: Awaited<ReturnType<typeof puzzleImportControls>>): Transition[] {
  return [
    via('Opens Settings', 'App: Settings', async () => {
      await w.s.apply(openSettings, id);
      await d.see(H.soundEffectsSwitch);
    }),
    ...admin(d),
    via('Opens puzzle import', 'App: Adding puzzles', async () => {
      const games = registeredHarnessGames(d.s);
      if (!games.some((g) => g.shared.id === 'chess'))
        registerHarnessGames(d.s.harness.composition, [
          ...games,
          CHESS_HARNESS_GAME,
        ]);
      await w.s.apply(followPuzzleImport, id, 'chess');
      await d.see('puzzle-load-content');
    }),
    via('Team access is allowed', 'Puzzle loading: Team access', async () => {
      await w.s.apply(openLoaderPlace, id, 'load');
      expect((await read()).denied).toBe(false);
    }),
    via('A complete file is found', 'Lichess file: Saved', async () => {
      await w.s.apply(savePuzzleFile, id);
      expect((await surveyPuzzleSource(d.s, id)).saved).toBe(true);
    }),
    via(
      'The current addition is ready',
      'Puzzle loading result: Ready',
      async () => {
        await wait('ready');
        expect((await read()).startOffered).toBe(true);
      }
    ),
  ];
}

export async function loading(w: AppWorld, id = 'alice'): Promise<Path> {
  const ctx = await puzzleImportControls(w, id);
  const { begin, read, wait } = ctx;
  let reason: string | null = null;
  return {
    steps: [
      ...preparePuzzleFile(ctx),
      via(
        'Starts adding puzzles from the saved file',
        'Puzzle loading result: Adding',
        async () => {
          await begin();
        }
      ),
      via('Adding puzzles fails', 'Puzzle loading result: Failed', async () => {
        await w.s.apply(failCatalogueLoad);
        await wait('failed');
        reason = (await read()).error;
        expect(reason).toContain('incomplete');
      }),
      via(
        'Starts adding puzzles again',
        'Puzzle loading result: Adding',
        async () => {
          await begin();
        }
      ),
      via(
        'Adding puzzles finishes',
        'Puzzle loading result: Finished',
        async () => {
          await w.s.apply(finishCatalogueLoad);
          await wait('finished');
          expect((await read()).added).toBeGreaterThan(0);
        }
      ),
    ],
    ends: {
      'Puzzle loading result: Finished': async () => {
        expect(reason).toContain('incomplete');
        const view = await read();
        expect(view.status).toBe('finished');
        expect(view.added).toBe(3);
        expect(view.broken).toBe(2);
        expect(view.error).toBeNull();
      },
    },
  };
}
