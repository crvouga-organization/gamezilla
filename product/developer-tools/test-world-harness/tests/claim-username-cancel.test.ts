import { expect, test } from 'bun:test';
import type { Driver } from '@platform/ui-testing-shared/driver';
import { Handles } from '@product/test-ids-shared/handles';
import { claimActorUsername } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { unwiredDriver, unwiredDriverNode } from './unwired-driver';

type Screen =
  | 'space'
  | 'stopped'
  | 'loading'
  | 'home'
  | 'opening'
  | 'profile'
  | 'edit'
  | 'handle'
  | 'leaving';

type ClaimState = {
  screen: Screen;
  name: string;
  slowProfile?: boolean;
};

const SCREEN_IDS: Readonly<Record<string, readonly Screen[]>> = {
  [Handles.statusCurrentUser]: [
    'loading',
    'home',
    'profile',
    'edit',
    'leaving',
  ],
  [Handles.spaceClose]: ['space'],
  [Handles.spaceBackToSpaces]: ['stopped'],
  [Handles.tabProfile]: ['home', 'opening', 'profile'],
  [Handles.profileEdit]: ['profile'],
  [Handles.profileDisplayUsername]: ['profile'],
  [Handles.profileEditUsername]: ['edit'],
  [Handles.profileUsernameInput]: ['handle'],
  [Handles.profileUsernameSave]: ['handle'],
  [Handles.profileUsernameSaved]: ['handle'],
  [Handles.profileUsernameCancel]: ['handle', 'leaving'],
  [Handles.navBack]: ['edit', 'handle'],
};

function visibleOn(screen: Screen, id: string): boolean {
  return SCREEN_IDS[id]?.includes(screen) === true;
}

function textOf(state: ClaimState, id: string): string {
  if (id === Handles.profileDisplayUsername) return '@guest';
  if (id === Handles.profileUsernameSaved) return 'Saved';
  if (id === Handles.profileUsernameInput) return state.name;
  return '';
}

function settleLeaving(state: ClaimState, id: string): void {
  if (state.screen !== 'leaving') return;
  if (
    id === Handles.profileEditUsername ||
    id === Handles.profileUsernameCancel
  )
    state.screen = 'edit';
}

function openProfile(state: ClaimState): void {
  if (state.screen === 'opening')
    throw new Error(
      'Tapped the Profile tab again while the profile was loading'
    );
  state.screen = state.slowProfile ? 'opening' : 'profile';
}

function tapClaim(state: ClaimState, id: string): void {
  if (!visibleOn(state.screen, id)) throw new Error(`${id} hidden`);
  if (id === Handles.spaceClose || id === Handles.spaceBackToSpaces) {
    state.screen = 'home';
    return;
  }
  if (id === Handles.tabProfile) return openProfile(state);
  if (id === Handles.profileEdit) {
    state.screen = 'edit';
    return;
  }
  if (id === Handles.profileEditUsername) {
    state.screen = 'handle';
    return;
  }
  if (id === Handles.profileUsernameSave) return;
  if (id === Handles.profileUsernameCancel) {
    state.screen = 'leaving';
    return;
  }
  throw new Error(`tap ${id}`);
}

function claimNode(state: ClaimState, id: string) {
  return unwiredDriverNode({
    tap: async () => tapClaim(state, id),
    input: async (text) => {
      if (id !== Handles.profileUsernameInput) throw new Error(`input ${id}`);
      state.name = text;
    },
    clear: async () => {
      if (id !== Handles.profileUsernameInput) throw new Error(`clear ${id}`);
      state.name = '';
    },
    isVisible: async () => visibleOn(state.screen, id),
    text: async () => textOf(state, id),
    wait: async (condition, options) => {
      if (condition === 'visible') {
        if (state.screen === 'loading') state.screen = 'home';
        if (options?.visibleOr?.some((key) => visibleOn(state.screen, key)))
          return;
        if (state.screen === 'opening' && id === Handles.profileEdit)
          state.screen = 'profile';
      }
      settleLeaving(state, id);
      if (typeof condition === 'object') {
        if (textOf(state, id) !== condition.text) throw new Error(`${id} text`);
        return;
      }
      if (condition === 'visible' && !visibleOn(state.screen, id))
        throw new Error(`${id} hidden`);
    },
    expect: {
      visible: async () => {
        settleLeaving(state, id);
        if (!visibleOn(state.screen, id)) throw new Error(`${id} hidden`);
      },
      hidden: async () => {
        settleLeaving(state, id);
        if (visibleOn(state.screen, id)) throw new Error(`${id} shown`);
      },
      text: async (expected) => {
        if (textOf(state, id) !== expected) throw new Error(`${id} text`);
      },
    },
  });
}

function claimUi(state: ClaimState): Driver {
  return unwiredDriver({
    get: (id) => claimNode(state, id),
  });
}

function isProductHarness(value: unknown): value is ProductHarness {
  return (
    typeof value === 'object' &&
    value !== null &&
    'actors' in value &&
    value.actors instanceof Map &&
    'session' in value
  );
}

function harnessWith(ui: Driver): ProductHarness {
  const candidate: unknown = {
    actors: new Map([
      ['carol', { id: 'carol', ui, currentPath: async () => '/profile' }],
    ]),
    runtime: {
      launchActor: () => Promise.reject(new Error('Unexpected launch')),
    },
    harness: {},
    probes: { snapshot: null },
    session: {
      ports: {
        sql: {},
        ui: { kind: 'bun-webview', webOrigin: 'http://app.test' },
        http: { kind: 'in-process' },
        drainServerHttp: { current: async () => undefined },
      },
    },
  };
  if (!isProductHarness(candidate))
    throw new Error('the fake product harness is missing a part');
  return candidate;
}

test('claiming a username waits until Edit profile is back after Cancel', async () => {
  const state: ClaimState = { screen: 'profile', name: '' };
  const ui = claimUi(state);
  await Promise.resolve(claimActorUsername.act(harnessWith(ui), 'carol'));
  expect(state.screen).toBe('edit');
  expect(state.name).toBe('carol');
  expect(await ui.get(Handles.profileEditUsername).isVisible()).toBe(true);
});

for (const screen of ['loading', 'edit', 'space', 'stopped'] as const) {
  test(`claiming a username reaches the editor from ${screen}`, async () => {
    const state: ClaimState = { screen, name: '' };
    await Promise.resolve(
      claimActorUsername.act(harnessWith(claimUi(state)), 'carol')
    );
    expect(state.screen).toBe('edit');
    expect(state.name).toBe('carol');
  });
}

test('a persistent tab is not a second navigation while the profile loads', async () => {
  const state: ClaimState = { screen: 'home', name: '', slowProfile: true };
  await Promise.resolve(
    claimActorUsername.act(harnessWith(claimUi(state)), 'carol')
  );
  expect(state.screen).toBe('edit');
  expect(state.name).toBe('carol');
});
