import { expect } from 'bun:test';
import {
  chooseWorldDevice,
  shownWorldDevices,
} from '@apps/developer-console/developer-world-views';
import { signedInAccountOf } from '@product/test-world-harness/identity';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import {
  connectionStateShown,
  openConnectionInSettings,
} from '@product/app-shell-harness/app-settings';
import { device } from '@product/app-shell-harness/journey-app';
import type {
  AppWorld,
  Path,
  Transition,
} from '@product/app-shell-harness/journey-route';
import { via } from '@product/app-shell-harness/journey-route';
import { beforePlay } from '@product/app-shell-harness/journey-tour-account';
import {
  playAndReport,
  transition,
} from '@product/app-shell-harness/journey-tour-play';
import { Handles as H } from '@product/test-ids-shared/handles';
import { dashboard, loading, observatory } from './model-administration';
import { openTools } from './model-tools';
import { tools } from './model-tour-tools';

function inspection(w: AppWorld): Transition[] {
  return [
    openTools(w),
    via(
      'Reads device inspection scope',
      'Tools: Inspection scope',
      async () => {
        await w.s.apply(chooseWorldDevice, 'alice', true);
        expect(await w.s.read(shownWorldDevices)).toEqual(['alice']);
        await device(w);
      }
    ),
    via(
      'Reads sync inspection scope',
      'Inspectors: Sync inspection',
      async () => {
        await w.s.apply(openConnectionInSettings, 'alice');
        await w.s.until((s) => connectionStateShown(s, 'alice'), {
          pred: (v) => v === 'connected',
          maxMs: 15000,
        });
      }
    ),
    via('Opens Spaces', 'App: Spaces', async () => {
      await w.s.apply(backToTabs, 'alice');
      await (await device(w)).tab(H.tabSpaces);
    }),
  ];
}
async function administration(w: AppWorld): Promise<Transition[]> {
  const catalogue = (await loading(w, 'librarian')).steps;
  const users = (await observatory(w, 'operator')).steps;
  await device(w);
  return [
    transition(catalogue, 'Opens the administration site'),
    transition(catalogue, 'Signs in with an administrator account'),
    transition(catalogue, 'Opens puzzle import'),
    transition(catalogue, 'Team access is allowed'),
    transition(catalogue, 'A complete file is found'),
    transition(catalogue, 'The current addition is ready'),
    transition(catalogue, 'Starts adding puzzles from the saved file'),
    transition(catalogue, 'Adding puzzles finishes'),
    via('Leaves adding puzzles', 'Administration: Dashboard', async () => {
      await dashboard(await device(w, 'librarian'));
      await device(w);
    }),
    ...(await tools(w)),
    transition(users, 'Opens the administration site'),
    transition(users, 'Signs in with an administrator account'),
    transition(users, 'Opens the User Observatory'),
    transition(users, 'Watches someone live'),
    transition(users, 'Returns to the User Observatory'),
    transition(users, 'Opens the Synthetic Population panel'),
    transition(users, 'Opens the control panel'),
    via('Returns to the dashboard', 'Administration: Dashboard', async () => {
      await dashboard(await device(w, 'operator'));
    }),
    ...inspection(w),
  ];
}
export async function tour(w: AppWorld): Promise<Path> {
  const { d, account, introduction } = await beforePlay(w);
  return {
    steps: [
      ...introduction,
      ...(await playAndReport(d)),
      ...(await administration(w)),
    ],
    ends: {
      'Identity: Account signed in': async () => {
        expect(await w.s.read(signedInAccountOf, d.id)).toBe(account);
      },
      'Spaces: Lobby': async () => {
        const current = await device(w);
        await current.see(H.spaceStart);
        await current.hidden(H.spacesNeedConnection);
      },
    },
  };
}
