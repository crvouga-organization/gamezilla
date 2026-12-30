import { expect } from 'bun:test';
import {
  expectVisible,
  JOURNEY_WAIT_MS,
  openTab,
  tap,
} from '@product/app-shell-harness/journey-gestures';
import { Handles as H } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import {
  deviceMemberIdOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import type { AppWorld, Transition } from './journey-route';
import { via } from './journey-route';

export async function device(w: AppWorld, id = 'alice') {
  const s = await w.s.read((surface) => surface);
  const ui = await actorUi(s, id);
  await ui.activate?.();
  const see = (control: string) => expectVisible(ui, control);
  const hit = (control: string) => tap(ui, control);
  const text = (control: string, value: string) =>
    ui
      .get(control)
      .expect.text(value, { timeoutMs: JOURNEY_WAIT_MS, exact: false });
  const tab = (control: string) => openTab(ui, control);
  const hidden = (control: string) =>
    ui.get(control).expect.hidden({ timeoutMs: JOURNEY_WAIT_MS });
  const guest = async () => {
    expect(await signedInAccountOf(s, id)).toBeNull();
    expect(await deviceMemberIdOf(s, id)).toBeTruthy();
  };
  return { w, s, id, ui, hit, see, hidden, tab, text, guest };
}
export type Device = Awaited<ReturnType<typeof device>>;

export function newSpace(d: Device): Transition[] {
  return [
    via('Opens Spaces', 'App: Spaces', async () => {
      await d.tab(H.tabSpaces);
      await d.see(H.spaceStart);
    }),
    ...createSpace(d),
  ];
}
export function createSpace(d: Device): Transition[] {
  return [
    via('Creates a space online', 'Spaces: Starting a space', async () => {
      await d.hit(H.spaceStart);
      await d.see(H.spaceClose);
    }),
    via('SpaceOpened', 'Spaces: Hosting a space', async () => {
      await d.see(H.spaceStop);
      await d.see(H.gameMenu('chess'));
    }),
  ];
}

export function chess(d: Device): Transition {
  return [
    'Opens chess choices',
    ['Games: Chess choices'],
    async () => {
      await d.ui
        .get(H.gameMenu('chess'))
        .wait('enabled', { timeoutMs: JOURNEY_WAIT_MS });
      await d.hit(H.gameMenu('chess'));
      await d.see(H.gameChoices);
    },
  ];
}
