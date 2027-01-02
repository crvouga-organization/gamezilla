import { afterEach, expect, mock, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { ClockProvider } from '@platform/clock-client/solid';
import { createHarnessClock } from '@platform/clock-shared/harness-clock';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { VisitSession } from '@product/space-ui-client/testing';
import type { SpacePerson as SpaceShellPerson } from '@product/space-ui-client/visit';
import {
  SpaceHomeScreenView,
  spaceHomePeople,
} from '@product/spaces-client/space-home-screen-view';
import {
  type SpaceScreenChromeValue,
  SpaceScreenChromeValueProvider,
} from '@product/spaces-client/space-screen-chrome';
import { SpaceScreenFrame } from '@product/spaces-client/space-screen-frame';
import { LAUNCHER_MODES } from '@product/spaces-client/spaces-story.example';
import { Handles } from '@product/test-ids-shared/handles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';
import { paintedFrame } from './painted-frame';

type Viewpoint = 'host' | 'guest';

afterEach(cleanup);

const noop = (): void => {};

const AVERY: SpaceShellPerson = {
  id: 'avery',
  kind: 'person',
  name: 'avery',
  host: true,
};
const GUESTS: readonly SpaceShellPerson[] = ['sam', 'jo', 'kit', 'lee'].map(
  (name) => ({ id: name, kind: 'person', name })
);

function chrome(input: {
  role: Viewpoint;
  people: readonly SpaceShellPerson[];
  onPeopleRead?: () => void;
  onSettings?: () => void;
  onPeople?: () => void;
  onActivity?: () => void;
}): SpaceScreenChromeValue {
  return {
    spaceId: 'space-1',
    spaceName: 'Friday game night',
    title: 'Friday game night',
    runsRoom: input.role === 'host',
    hostName: 'avery',
    presentCount: input.people.length,
    get people() {
      input.onPeopleRead?.();
      return input.people;
    },
    hostOffline: false,
    status: 'ready',
    onBack: noop,
    backLabel: undefined,
    backTarget: 'Spaces',
    onMembers: input.onPeople ?? noop,
    onActivity: input.onActivity ?? noop,
    activity: null,
    onSettings: input.role === 'host' ? (input.onSettings ?? noop) : undefined,
    onMinimize: noop,
    onLeave: noop,
    onStop: input.role === 'host' ? noop : undefined,
    onPersonAction: noop,
    personCapabilities: [],
    testIds: {
      back: Handles.spaceBackToSpaces,
      title: Handles.spaceTitle,
      people: Handles.spaceMembersButton,
      activity: Handles.spaceActivityButton,
      settings: Handles.spaceSettings,
      minimize: Handles.spaceClose,
      leave: Handles.spaceLeave,
      stop: Handles.spaceStop,
    },
  };
}

const PAINTS_TO_OPEN_HOME = 4;

function mount(input: {
  role: Viewpoint;
  people: readonly SpaceShellPerson[];
  onPeopleRead?: () => void;
  width?: number;
  following?: () => boolean;
  offline?: () => boolean;
  onSelectMode?: (modeId: string) => void;
  onPrepareMode?: (modeId: string) => void;
  onSettings?: () => void;
  onPeople?: () => void;
  onActivity?: () => void;
  painted?: ReturnType<typeof paintedFrame>;
  time?: ReturnType<typeof createHarnessClock>;
}): HTMLElement {
  const time = input.time ?? createHarnessClock();
  const { container } = renderWithI18n(() => (
    <ClockProvider
      clock={time.clock}
      timers={time.timers}
      frame={input.painted?.port}
    >
      <TaskContext viewport={{ width: input.width ?? 390, height: 844 }}>
        <VisitSession access={input.following?.() ? 'following' : 'active'}>
          <SpaceScreenChromeValueProvider value={chrome(input)}>
            <SpaceScreenFrame>
              <SpaceHomeScreenView
                offline={input.offline?.()}
                modes={LAUNCHER_MODES}
                can={{
                  chooseGame: input.role === 'host',
                  setUpGame: input.role === 'host',
                  managePeople: input.role === 'host',
                }}
                onSelectMode={input.onSelectMode ?? noop}
                onPrepareMode={input.onPrepareMode}
              />
            </SpaceScreenFrame>
          </SpaceScreenChromeValueProvider>
        </VisitSession>
      </TaskContext>
    </ClockProvider>
  ));
  const painted = input.painted;
  if (painted) {
    for (let paints = 0; paints < PAINTS_TO_OPEN_HOME; paints += 1) {
      painted.paint();
      time.clock.advance(0);
      flush();
    }
  }
  return container;
}

const you = (person: SpaceShellPerson): SpaceShellPerson => ({
  ...person,
  you: true,
});

test('the screen is the catalogue template and mode-first launcher, in one shell', () => {
  const container = mount({ role: 'host', people: [you(AVERY)] });
  expect(
    container.querySelectorAll('[data-component="SpaceStageTemplate"]')
  ).toHaveLength(1);
  expect(
    container.querySelectorAll('[data-component="SpaceLauncher"]')
  ).toHaveLength(1);
  expect(screen.getAllByTestId(Handles.spaceTitle)).toHaveLength(1);
  expect(screen.getByTestId(Handles.spaceTitle).textContent).toBe(
    'Friday game night'
  );
  expect(
    container.querySelector('[data-component="MainMenuScreen"]')
  ).toBeNull();
  expect(screen.queryByText('Pick a game')).toBeNull();
});

test('picking a mode does not build portraits', () => {
  const onSelectMode = mock();
  const onPeopleRead = mock();
  mount({ role: 'host', people: [you(AVERY)], onSelectMode, onPeopleRead });
  expect(screen.getByText('Choose a mode')).toBeTruthy();
  fireEvent.click(screen.getByTestId(Handles.spaceMode('vs-bot')));
  expect(onSelectMode).toHaveBeenCalledWith('vs-bot');
  expect(onPeopleRead).not.toHaveBeenCalled();
});

// regression: space-guest-invited-to-pick-game
test('a guest is told the host is choosing a mode, and is not invited to pick', () => {
  for (const guests of [GUESTS.slice(0, 1), GUESTS]) {
    const onSelectMode = mock();
    const [me, ...others] = guests;
    if (me === undefined) throw new Error('a guest is needed');
    mount({ role: 'guest', people: [AVERY, you(me), ...others], onSelectMode });
    const told = screen.getByTestId(Handles.spaceHostChoosesGame);
    expect(told.textContent).toBe('avery is choosing a mode');
    expect(screen.queryByText(/^Choose a mode/)).toBeNull();
    expect(screen.queryByText(/suggest/i)).toBeNull();
    const tile = screen.getByTestId(Handles.spaceMode('vs-bot'));
    expect(tile.getAttribute('aria-disabled')).toBe('true');
    expect(tile).not.toHaveAttribute('aria-pressed');
    expect(tile).toHaveAttribute('tabindex', '-1');
    fireEvent.click(tile);
    expect(onSelectMode).not.toHaveBeenCalled();
    cleanup();
  }
});

// regression: game-chooser-hides-the-room
// regression: space-desktop-members-only-in-header
// regression: who-is-here-lone-person-row
// regression: game-chooser-faces-cropped-to-slivers
// regression: space-games-header-repeats-faces
test('who is here is the top bar\u2019s first action, never a row of faces, at any width', () => {
  for (const width of [390, 1440]) {
    const onPeople = mock();
    const container = mount({
      role: 'guest',
      people: [
        AVERY,
        ...GUESTS.map((guest, i) => (i === 0 ? you(guest) : guest)),
      ],
      width,
      onPeople,
    });
    expect(
      container.querySelectorAll('[data-component="SpacePeopleRow"]')
    ).toHaveLength(0);
    expect(
      container.querySelectorAll('[data-component="SpacePersonCell"]')
    ).toHaveLength(0);
    expect(
      container.querySelector('[data-component="AvatarGroup"]')
    ).toBeNull();
    const people = screen.getByTestId(Handles.spaceMembersButton);
    expect(people.closest('[data-space-row="tools"]')).not.toBeNull();
    fireEvent.click(people);
    expect(onPeople).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('avery is choosing a mode');
    cleanup();
  }
});

// regression: space-activity-hidden-until-game
test.each([390, 1440])(
  'Activity stays out of the launcher bar at %ipx',
  (width) => {
    mount({ role: 'host', people: [you(AVERY)], width, onActivity: mock() });
    expect(screen.queryByTestId(Handles.spaceActivityButton)).toBeNull();
  }
);

// regression: space-games-no-visible-invite
test('Settings opens the space administration for its host', () => {
  const onSettings = mock();
  mount({ role: 'host', people: [you(AVERY)], onSettings });
  fireEvent.click(screen.getByTestId(Handles.spaceSettings));
  expect(onSettings).toHaveBeenCalledTimes(1);
});

test('the host opens People from the bar without active or idle chips in the launcher', () => {
  const onPeople = mock();
  const container = mount({
    role: 'host',
    people: [
      you(AVERY),
      { id: 'sam', kind: 'person', name: 'sam' },
      { id: 'jo', kind: 'person', name: 'jo', status: 'away' },
    ],
    onPeople,
  });
  expect(screen.getByRole('heading', { name: 'Choose a mode' })).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'In this space' })).toBeNull();
  expect(container.querySelector('[data-member]')).toBeNull();
  fireEvent.click(screen.getByTestId(Handles.spaceMembersButton));
  expect(onPeople).toHaveBeenCalledTimes(1);
});

// regression: space-seats-explained-twice
// regression: game-list-watch-rule-unclear
// regression: space-game-list-repeats-spectator-rule
test('with more people than a game seats, the launcher never explains seats or watching', () => {
  for (const role of ['host', 'guest'] as const) {
    const container = mount({
      role,
      people: [
        role === 'host' ? you(AVERY) : AVERY,
        ...GUESTS.map((guest, i) =>
          role === 'guest' && i === 0 ? you(guest) : guest
        ),
      ],
    });
    const text = container.textContent ?? '';
    expect(text).not.toMatch(
      /watch|seats? the players|everyone else here|\d+ play\b/i
    );
    for (const mode of LAUNCHER_MODES)
      expect(screen.getByTestId(Handles.spaceMode(mode.id)).textContent).toBe(
        mode.label
      );
    cleanup();
  }
});

// regression: space-launcher-singular-human
test('a solo host is never counted as a number of players', () => {
  const container = mount({ role: 'host', people: [you(AVERY)] });
  expect(container.textContent ?? '').not.toMatch(/\b\d+ players?\b/);
  expect(screen.getByRole('heading', { name: 'Choose a mode' })).toBeTruthy();
});

// regression: space-home-too-many-action-lists
test('the space home offers each mode once, with no stacked quick or recent action lists', () => {
  const container = mount({ role: 'host', people: [you(AVERY), ...GUESTS] });
  for (const mode of LAUNCHER_MODES)
    expect(screen.getAllByTestId(Handles.spaceMode(mode.id))).toHaveLength(1);
  expect(
    container.querySelectorAll('[data-component="SpaceLauncher"]')
  ).toHaveLength(1);
  expect(container.textContent ?? '').not.toMatch(/quick actions|recent/i);
});

test('each registered mode renders one launcher tile with its harness handle', () => {
  mount({ role: 'host', people: [you(AVERY)] });
  for (const mode of LAUNCHER_MODES) {
    expect(screen.getByTestId(Handles.spaceMode(mode.id))).toBeTruthy();
  }
});

test('while choosing, the host is choosing, the rest watch, the quiet stay away', () => {
  expect(
    spaceHomePeople([
      AVERY,
      { id: 'sam', kind: 'person', name: 'sam' },
      { id: 'jo', kind: 'person', name: 'jo', status: 'away' },
    ]).map((person) => person.status)
  ).toEqual(['choosing', 'watching', 'away']);
});

test('preparing a mode on touch or focus leaves the room on the launcher', () => {
  const onPrepareMode = mock();
  const onSelectMode = mock();
  mount({
    role: 'host',
    people: [you(AVERY)],
    onPrepareMode,
    onSelectMode,
  });
  const tile = screen.getByTestId(Handles.spaceMode('vs-bot'));
  fireEvent.pointerDown(tile);
  expect(onPrepareMode).toHaveBeenCalledTimes(1);
  expect(onPrepareMode).toHaveBeenLastCalledWith('vs-bot');
  fireEvent.focus(tile);
  expect(onPrepareMode).toHaveBeenCalledTimes(2);
  expect(onSelectMode).not.toHaveBeenCalled();
  fireEvent.click(tile);
  expect(onSelectMode).toHaveBeenCalledWith('vs-bot');
});

// regression: game-opened-inside-the-tap-that-chose-it
test('a tapped mode shows it is opening before its screen is built', () => {
  const time = createHarnessClock();
  const painted = paintedFrame();
  const onSelectMode = mock();
  mount({
    role: 'host',
    people: [you(AVERY)],
    onSelectMode,
    painted,
    time,
  });
  const tile = screen.getByTestId(Handles.spaceMode('vs-bot'));

  fireEvent.click(tile);

  expect(tile.getAttribute('aria-busy')).toBe('true');
  expect(tile.querySelector('[data-activity-indicator]')).toHaveAttribute(
    'aria-hidden',
    'true'
  );
  expect(
    screen
      .getByTestId(Handles.spaceMode('multiplayer'))
      .getAttribute('aria-busy')
  ).toBeNull();
  expect(onSelectMode).not.toHaveBeenCalled();

  painted.paint();
  time.clock.advance(0);

  expect(onSelectMode).toHaveBeenCalledTimes(1);
  expect(onSelectMode).toHaveBeenCalledWith('vs-bot');
  expect(tile.getAttribute('aria-busy')).toBeNull();
  expect(tile.querySelector('[data-activity-indicator]')).toBeNull();
});

test('a handoff while opening a mode cancels the choice and preserves the launcher', () => {
  const time = createHarnessClock();
  const painted = paintedFrame();
  const [following, setFollowing] = createSignal(false);
  const select = mock();
  const prepare = mock();
  mount({
    role: 'host',
    people: [you(AVERY)],
    onSelectMode: select,
    onPrepareMode: prepare,
    following,
    painted,
    time,
  });
  const tile = screen.getByTestId(Handles.spaceMode('vs-bot'));
  fireEvent.click(tile);
  expect(tile).toHaveAttribute('aria-busy', 'true');
  setFollowing(true);
  flush();
  painted.paint();
  time.clock.advance(0);
  expect(select).not.toHaveBeenCalled();
  expect(tile).toHaveAttribute('aria-disabled', 'true');
  fireEvent.focus(tile);
  expect(prepare).not.toHaveBeenCalled();
  setFollowing(false);
  flush();
  expect(tile).toBeInTheDocument();
  expect(tile).not.toHaveAttribute('aria-disabled');
  fireEvent.click(tile);
  painted.paint();
  time.clock.advance(0);
  expect(select).toHaveBeenCalledTimes(1);
});
