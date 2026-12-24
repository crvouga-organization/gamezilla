import { expect } from 'bun:test';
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
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { openAccount, openSettings } from '@product/test-world-harness/shell-actions';
import {
  onlineNowRow,
  openPersonApp,
  openUserObservatory,
  watchedPlace,
  watchedScreen,
  watchLive,
} from '@product/observatory-actions-harness/user-observatory-actions';
import { ADMINISTRATION_PATH } from '@product/observatory-shared/observatory-routes';
import { type Device, device } from '@product/app-shell-harness/journey-app';
import type {
  AppWorld,
  Path,
  Transition,
} from '@product/app-shell-harness/journey-route';
import { via } from '@product/app-shell-harness/journey-route';
import {
  openControlPanel,
  pauseOneSyntheticUser,
  syntheticUserPausedShown,
} from '@product/synthetic-population-harness/control-panel-actions';
import {
  changeDesiredSyntheticPopulation,
  desiredSyntheticPopulation,
  desiredSyntheticPopulationShown,
  givenDesiredSyntheticPopulation,
  openSyntheticPopulationPanel,
  openSyntheticUserDirectory,
} from '@product/synthetic-population-harness/observatory-actions';
import {
  givenSyntheticUser,
  syntheticUserNamed,
} from '@product/synthetic-population-harness/synthetic-user-fixtures';
import { Handles as H } from '@product/test-ids-shared/handles';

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
const cedar = 'Cedar';
async function observatoryControls(w: AppWorld, id: string) {
  const d = await device(w, id);
  const open = async () => {
    await w.s.apply(openUserObservatory, id);
    await w.s.until((s) => onlineNowRow(s, id, 'bob'), {
      pred: (v) => v !== null,
      maxMs: 15000,
    });
  };
  const panel = async () => {
    await w.s.apply(openSyntheticPopulationPanel, id);
    await d.see('synthetic-population-open-directory');
  };
  const control = async () => {
    expect(await openControlPanel(d.s, id, cedar)).toBe(true);
    await d.see('synthetic-population-pause');
  };
  const status = { watched: false };
  return { d, w, id, open, control, panel, status };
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

function browsePopulation({
  panel,
  w,
  d,
  control,
}: Awaited<ReturnType<typeof observatoryControls>>): Transition[] {
  return [
    via(
      'Opens the Synthetic Population panel',
      'Observatory: Synthetic Population panel',
      async () => {
        await w.s.apply(givenDesiredSyntheticPopulation, 1);
        await w.s.apply(givenSyntheticUser, cedar, false);
        await panel();
      }
    ),
    via('Opens a Synthetic User', 'Observatory: Synthetic User', async () => {
      await control();
      expect((await syntheticUserNamed(d.s, cedar)).username).toBe(cedar);
    }),
    via(
      'Returns to the Synthetic Population panel',
      'Observatory: Synthetic Population panel',
      async () => {
        await panel();
      }
    ),
  ];
}

function managePopulation({
  panel,
  control,
  w,
  id,
  d,
}: Awaited<ReturnType<typeof observatoryControls>>): Transition[] {
  return [
    via(
      'Opens the desired synthetic population',
      'Observatory: Desired synthetic population',
      async () => {
        await w.s.apply(openSyntheticUserDirectory, id);
        await w.s.until((s) => desiredSyntheticPopulationShown(s, id), {
          maxMs: 10000,
          pred: (n) => n === 1,
        });
      }
    ),
    via(
      'Changes the desired synthetic population',
      'Observatory: Desired synthetic population',
      async () => {
        await w.s.apply(changeDesiredSyntheticPopulation, id, 2);
        await w.s.until(desiredSyntheticPopulation, {
          pred: (n) => n === 2,
          maxMs: 10000,
        });
      }
    ),
    via(
      'Returns to the Synthetic Population panel',
      'Observatory: Synthetic Population panel',
      async () => {
        await panel();
      }
    ),
    via('Opens the control panel', 'Observatory: Control panel', async () => {
      await control();
    }),
    via(
      'Pauses, resumes or restarts Synthetic Users',
      'Observatory: Control panel',
      async () => {
        await w.s.apply(pauseOneSyntheticUser, id, cedar);
        await d.text('synthetic-population-availability', 'Paused');
      }
    ),
  ];
}

export async function observatory(w: AppWorld, id = 'alice'): Promise<Path> {
  const ctx = await observatoryControls(w, id);
  const { d, status } = ctx;
  return {
    steps: [
      ...admin(d),
      ...followVisitor(ctx),
      ...browsePopulation(ctx),
      ...managePopulation(ctx),
    ],
    ends: {
      'Observatory: Control panel': async () => {
        expect(status.watched).toBe(true);
        await w.s.apply(openSyntheticUserDirectory, id);
        await w.s.until((s) => syntheticUserPausedShown(s, id, cedar), {
          pred: Boolean,
          maxMs: 10000,
        });
        expect(await w.s.read(desiredSyntheticPopulationShown, id)).toBe(2);
        expect(await w.s.read(desiredSyntheticPopulation)).toBe(2);
        expect(await openControlPanel(d.s, id, cedar)).toBe(true);
        await d.see('synthetic-population-resume');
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
